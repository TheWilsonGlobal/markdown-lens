/**
 * Webview host: renders a markdown document into a webview, keeps it in sync
 * with the document, the settings and the colour theme, and mediates the
 * messages defined in ./messages.
 */
import * as vscode from 'vscode'
import * as path from 'path'
import { randomBytes } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { render, type MdOptions } from '../render/markdown'
import type { ResourceEnv } from '../render/resource-uri'
import { readSettings, affectsSettings } from '../config'
import { resolveTheme } from './theme'
import { buildCsp } from './csp'
import {
  classifyLink,
  isPathWithinRoots,
  parseRelativeTarget,
} from './link-policy'
import type {
  HostToWebviewMessage,
  PreviewSettings,
  PreviewTheme,
  WebviewCommandName,
  WebviewToHostMessage,
} from './messages'

/** Debounce for re-rendering on document edits. The source polled; we do not. */
const RENDER_DEBOUNCE_MS = 300

/**
 * Documents above this size are not rendered.
 *
 * Every update runs the full markdown-it pipeline and then ships the document
 * TWICE over the webview channel (once as HTML, once as raw source for the
 * toggle). On a multi-megabyte file that is enough to lock up the extension
 * host - and because this extension is the DEFAULT markdown editor, the frozen
 * UI is also the UI the user would need in order to escape back to the text
 * editor. Refusing up front keeps that exit responsive.
 *
 * 2 MB is far above any hand-written document and well below the size where the
 * pipeline becomes a problem.
 */
const MAX_RENDER_BYTES = 2 * 1024 * 1024

/** Extensions we are willing to open as a nested preview. */
const MARKDOWN_EXTENSIONS = new Set(['.md', '.mdx', '.mkd', '.markdown'])

/** Context key driving the `when` clause on our keybindings. */
export const FOCUS_CONTEXT_KEY = 'markdown-lens.focus'

/**
 * Owns one webview for one document. Used both by the standalone preview panel
 * and by the custom editor, which differ only in who creates the webview.
 */
export class PreviewSession implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = []
  private renderTimer: ReturnType<typeof setTimeout> | undefined
  private version = 0
  private disposed = false
  private ready = false

  constructor(
    private readonly webview: vscode.Webview,
    private readonly document: vscode.TextDocument,
    private readonly extensionUri: vscode.Uri,
    private readonly onDidFocusChange: (focused: boolean) => void,
  ) {
    this.webview.options = {
      enableScripts: true,
      localResourceRoots: this.localResourceRoots(),
    }

    this.webview.html = this.buildHtml()

    this.disposables.push(
      this.webview.onDidReceiveMessage((message: WebviewToHostMessage) => {
        void this.handleMessage(message)
      }),
    )

    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument(event => {
        if (event.document.uri.toString() === this.document.uri.toString()) {
          this.scheduleUpdate()
        }
      }),
    )

    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration(event => {
        if (affectsSettings(event, this.document.uri)) {
          // Settings changes take effect live - no reload required.
          this.update()
        }
      }),
    )

    this.disposables.push(
      vscode.window.onDidChangeActiveColorTheme(() => {
        // Only matters while the theme setting is `auto`, but re-rendering is
        // cheap enough that gating it would just add a branch to get wrong.
        if (this.currentSettings().theme === 'auto') {
          this.update()
        }
      }),
    )

    // Registered unconditionally and gated on the *live* setting inside the
    // handler. Reading the setting here instead would freeze the decision at
    // construction: toggling `scrollSync` on later would leave editor->preview
    // sync dead while preview->editor sync (which checks live in revealLine)
    // came back, a half-enabled state with no way out but reopening the panel.
    this.disposables.push(
      vscode.window.onDidChangeTextEditorSelection(event => {
        if (!this.currentSettings().scrollSync) {
          return
        }
        if (
          event.textEditor.document.uri.toString() ===
          this.document.uri.toString()
        ) {
          this.post({
            type: 'scrollToLine',
            line: event.selections[0]?.active.line ?? 0,
          })
        }
      }),
    )
  }

  /** Roots the webview may load local content from. */
  private localResourceRoots(): vscode.Uri[] {
    const roots = [
      vscode.Uri.joinPath(this.extensionUri, 'media'),
      vscode.Uri.joinPath(this.extensionUri, 'dist'),
    ]

    const folder = vscode.workspace.getWorkspaceFolder(this.document.uri)
    if (folder) {
      roots.push(folder.uri)
    } else if (this.document.uri.scheme === 'file') {
      // Loose file outside a workspace: allow only its own directory. Guarded
      // on the scheme because joinPath on an `untitled:` URI produces a root
      // that does not correspond to any real directory.
      roots.push(vscode.Uri.joinPath(this.document.uri, '..'))
    }

    return roots
  }

  private currentSettings(): PreviewSettings {
    return readSettings(this.document.uri)
  }

  /** Rebuild and push the rendered document. */
  update(): void {
    if (this.disposed || !this.ready) {
      return
    }

    const settings = this.currentSettings()
    const theme = resolveTheme(settings)

    // Read the document once: `html` and `markdown` must describe the same
    // revision, and a second getText() could observe a later edit.
    const markdown = this.document.getText()

    const bytes = Buffer.byteLength(markdown, 'utf8')
    if (bytes > MAX_RENDER_BYTES) {
      this.post({
        type: 'update',
        html: oversizeNotice(bytes),
        // Deliberately empty: shipping the source here is half of what makes a
        // large document expensive, and the raw toggle would freeze the webview
        // just as the render would.
        markdown: '',
        settings,
        theme,
        version: ++this.version,
      })
      return
    }

    this.post({
      type: 'update',
      html: this.renderDocument(markdown, settings, theme),
      // Sent unmodified, frontmatter included - see UpdateMessage.markdown.
      markdown,
      settings,
      theme,
      version: ++this.version,
    })
  }

  private scheduleUpdate(): void {
    if (this.renderTimer) {
      clearTimeout(this.renderTimer)
    }
    this.renderTimer = setTimeout(() => {
      this.renderTimer = undefined
      this.update()
    }, RENDER_DEBOUNCE_MS)
  }

  /** Run the pure pipeline with a webview-aware resource resolver. */
  private renderDocument(
    markdown: string,
    settings: PreviewSettings,
    theme: PreviewTheme,
  ): string {
    const options: MdOptions = {
      plugins: settings.enabledPlugins,
      theme,
    }

    const env: ResourceEnv = {
      resolveResource: reference => this.resolveResource(reference),
    }

    try {
      return render(markdown, options, env)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return `<p class="markdown-lens__render-error">Failed to render: ${escapeHtml(
        message,
      )}</p>`
    }
  }

  /**
   * Turn a document-relative reference into a webview URI. Returns undefined
   * when the reference escapes the allowed roots or cannot be parsed, leaving
   * the original in place rather than emitting a URI the webview will reject.
   */
  private resolveResource(reference: string): string | undefined {
    // `fsPath` is only meaningful for file: URIs. On an `untitled:` or `git:`
    // document it yields a bare relative-looking path, which path.resolve()
    // then anchors to the *process* working directory - somewhere inside the
    // VS Code installation. The containment check below would reject the
    // result anyway, but only after having resolved an attacker-influenced
    // reference against an unrelated directory; refuse up front instead.
    if (this.document.uri.scheme !== 'file') {
      return undefined
    }

    try {
      // Strip any query/fragment before touching the filesystem path, then
      // re-attach it so `image.png#anchor` and `?v=2` survive. Decoding happens
      // inside parseRelativeTarget, i.e. before the containment check below.
      const parsed = parseRelativeTarget(reference)
      if (!parsed) {
        return undefined
      }
      const { filePath, suffix } = parsed

      const documentDir = path.dirname(this.document.uri.fsPath)
      const absolute = path.resolve(documentDir, filePath)
      const target = vscode.Uri.file(absolute)

      if (!this.isWithinRoots(target)) {
        return undefined
      }

      return `${this.webview.asWebviewUri(target).toString()}${suffix}`
    } catch {
      return undefined
    }
  }

  /**
   * Guard against `../../../etc/passwd` style references.
   *
   * The comparison itself lives in link-policy.isPathWithinRoots so it can be
   * unit-tested without a `vscode` import; this method only supplies the roots.
   */
  private isWithinRoots(target: vscode.Uri): boolean {
    const roots = this.localResourceRoots().map(root => root.fsPath)

    if (!isPathWithinRoots(target.fsPath, roots)) {
      return false
    }

    // The textual check above is necessary but not sufficient: it compares
    // strings, so a symlink whose NAME sits inside the workspace but whose
    // TARGET is elsewhere passes it. In a repo the user merely cloned, that is
    // an attacker-authored link out to anywhere the extension host can read.
    //
    // Resolve the real path and re-check. `realpathSync` throws for a path that
    // does not exist yet, which is not itself suspicious (a link to a file that
    // is not there), so fall back to the textual result in that case rather
    // than refusing.
    // Both sides are resolved: a root can itself sit behind a symlink (a
    // workspace opened through one is ordinary), and comparing a real target
    // against a symlinked root would then refuse perfectly legitimate files.
    try {
      return isPathWithinRoots(
        realpathSync.native(target.fsPath),
        this.realRoots(roots),
      )
    } catch {
      return true
    }
  }

  /**
   * `localResourceRoots` with symlinks resolved, computed once per session.
   *
   * This runs for every image in the document on every re-render, i.e. on a
   * 300ms debounce while the user types. The roots do not change over a
   * session's life, so resolving them each time would be a syscall per image
   * per keystroke for an answer that never differs.
   */
  private resolvedRoots: string[] | undefined

  private realRoots(roots: readonly string[]): string[] {
    this.resolvedRoots ??= roots.map(root => {
      try {
        return realpathSync.native(root)
      } catch {
        return root
      }
    })
    return this.resolvedRoots
  }

  private async handleMessage(message: WebviewToHostMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        this.ready = true
        this.update()
        break

      case 'revealLine':
        this.revealLine(message.line)
        break

      case 'openLink':
        await this.openLink(message.href)
        break

      case 'copy':
        await vscode.env.clipboard.writeText(message.text)
        break

      case 'openSource':
        await vscode.commands.executeCommand(
          'markdown-lens.openSource',
          this.document.uri,
        )
        break
    }
  }

  /** Scroll the source editor to a line the webview scrolled past. */
  private revealLine(line: number): void {
    if (!this.currentSettings().scrollSync) {
      return
    }

    const editor = vscode.window.visibleTextEditors.find(
      candidate =>
        candidate.document.uri.toString() === this.document.uri.toString(),
    )
    if (!editor) {
      return
    }

    const clamped = Math.max(0, Math.min(line, editor.document.lineCount - 1))
    editor.revealRange(
      new vscode.Range(clamped, 0, clamped, 0),
      vscode.TextEditorRevealType.AtTop,
    )
  }

  /**
   * The webview never navigates itself. Anchors scroll internally (handled in
   * the webview), relative markdown opens a nested preview, and only
   * allow-listed remote schemes reach the system handler.
   *
   * Every href arriving here is untrusted: it comes from the document, and
   * `html: true` means a raw `<a href="...">` passes through markdown-it
   * verbatim. Both the scheme decision (classifyLink) and the containment
   * decision (isWithinRoots) are therefore mandatory, and both are made before
   * anything is handed to VS Code.
   */
  private async openLink(href: string): Promise<void> {
    if (!href) {
      return
    }

    switch (classifyLink(href)) {
      case 'anchor':
        // Anchors are the webview's business; nothing to do here.
        return

      case 'blocked':
        this.refuseLink(
          href,
          'its URI scheme is not allowed (only http, https and mailto are opened).',
        )
        return

      case 'external':
        await vscode.env.openExternal(vscode.Uri.parse(href))
        return

      case 'relative':
        await this.openRelativeLink(href)
        return
    }
  }

  /**
   * Open a document-relative link, but only if it stays inside the allowed
   * roots.
   *
   * The containment check gates BOTH exits - the nested preview and
   * `vscode.open`. Guarding only the latter would still let
   * `../../../../secrets.md` be read out through a preview panel, which is the
   * same disclosure by a different route.
   */
  private async openRelativeLink(href: string): Promise<void> {
    // Decoding happens here, inside parseRelativeTarget, and therefore strictly
    // before the containment check. `..%2F..%2Fsecret.txt` only reveals its
    // separators once decoded; checking first and decoding after would approve
    // a path that had not yet become traversing.
    // See the note in resolveResource: fsPath on a non-file document resolves
    // relative links against the process CWD, not against anything the user
    // would recognise as "next to this document".
    if (this.document.uri.scheme !== 'file') {
      this.refuseLink(
        href,
        'the document is not a file on disk, so relative links have no base.',
      )
      return
    }

    const parsed = parseRelativeTarget(href)
    if (!parsed) {
      this.refuseLink(href, 'it could not be decoded as a path.')
      return
    }

    const documentDir = path.dirname(this.document.uri.fsPath)
    const absolute = path.resolve(documentDir, parsed.filePath)
    const target = vscode.Uri.file(absolute)

    if (!this.isWithinRoots(target)) {
      this.refuseLink(
        href,
        'it resolves outside the workspace and the document folder.',
      )
      return
    }

    if (MARKDOWN_EXTENSIONS.has(path.extname(absolute).toLowerCase())) {
      const document = await vscode.workspace.openTextDocument(target)
      // Open in a new markdown-lens preview rather than navigating this one.
      await openPreviewForDocument(document, this.extensionUri, {
        beside: true,
      })
      return
    }

    await vscode.commands.executeCommand('vscode.open', target)
  }

  /**
   * Report a refused link. Warnings are surfaced rather than silently swallowed
   * so a blocked legitimate link is diagnosable, but the href is truncated: it
   * is attacker-controlled text and a long `data:` payload should not flood the
   * notification.
   */
  private refuseLink(href: string, reason: string): void {
    const shown = href.length > 120 ? `${href.slice(0, 120)}...` : href
    log(`Blocked link "${shown}": ${reason}`)
    void vscode.window.showWarningMessage(
      `Markdown Lens did not open this link because ${reason}`,
    )
  }

  /** Forward a keybinding to the webview. */
  sendCommand(name: WebviewCommandName): void {
    this.post({ type: 'command', name })
  }

  private post(message: HostToWebviewMessage): void {
    if (this.disposed) {
      return
    }
    void this.webview.postMessage(message)
  }

  /** Update the focus context key that gates our keybindings. */
  setFocused(focused: boolean): void {
    this.onDidFocusChange(focused)
  }

  /** The document this session renders. */
  get uri(): vscode.Uri {
    return this.document.uri
  }

  /**
   * Theme to stamp on <html> in the shell.
   *
   * The webview overwrites `data-theme` on the first `update`, but the shell
   * is parsed before that message arrives; without a seed the hljs stylesheets
   * would both be inert for a frame and code would flash unstyled.
   */
  private initialTheme(): PreviewTheme {
    return resolveTheme(this.currentSettings())
  }

  /**
   * Shell HTML: CSP with a per-SESSION nonce, plus the webview bundle.
   *
   * The nonce is generated once, here, and this runs once per PreviewSession -
   * updates post messages into the existing document rather than rebuilding the
   * shell, so the nonce does not rotate per render. That is fine: the nonce
   * exists to stop injected inline script from executing, and an attacker who
   * could read it out of the DOM would already be running script. Do not
   * describe it as per-render, which is the stronger claim it does not make.
   */
  private buildHtml(): string {
    const nonce = createNonce()
    const asset = (...segments: string[]): vscode.Uri =>
      this.webview.asWebviewUri(
        vscode.Uri.joinPath(this.extensionUri, ...segments),
      )

    const scriptUri = asset('dist', 'webview.js')
    const styleUri = asset('dist', 'webview.css')
    const katexStyleUri = asset('dist', 'katex.min.css')
    const hljsLightUri = asset('dist', 'hljs-github.css')
    const hljsDarkUri = asset('dist', 'hljs-github-dark.css')
    const { cspSource } = this.webview

    // script-src is scoped to the extension's own dist/ rather than to
    // cspSource, which is a bare origin and would therefore also authorise any
    // .js file in the user's workspace. See the note in csp.ts.
    const scriptBase = asset('dist').toString()

    const csp = buildCsp(cspSource, nonce, scriptBase)

    // Both hljs themes are linked unconditionally. Each is scoped at build
    // time to :root[data-theme="light"|"dark"] (see esbuild.mjs), so the
    // active one is selected by the `data-theme` attribute the webview already
    // sets on <html>. That keeps the swap pure CSS - no re-post on theme
    // change - and it honours an explicit light/dark setting, which a
    // prefers-color-scheme media query would ignore.
    return `<!DOCTYPE html>
<html lang="en" data-theme="${this.initialTheme()}">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link href="${katexStyleUri}" rel="stylesheet" />
<link href="${hljsLightUri}" rel="stylesheet" />
<link href="${hljsDarkUri}" rel="stylesheet" />
<link href="${styleUri}" rel="stylesheet" />
<title>Markdown Lens</title>
</head>
<body class="markdown-lens">
<div id="markdown-lens-root"></div>
<script type="module" nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`
  }

  dispose(): void {
    this.disposed = true
    if (this.renderTimer) {
      clearTimeout(this.renderTimer)
      this.renderTimer = undefined
    }
    for (const disposable of this.disposables.splice(0)) {
      disposable.dispose()
    }
  }
}

/**
 * Lazily created output channel. Created on first use so a session that never
 * blocks a link does not add an empty channel to the user's Output dropdown.
 */
let outputChannel: vscode.OutputChannel | undefined

/** Append a line to the extension's output channel. */
function log(message: string): void {
  outputChannel ??= vscode.window.createOutputChannel('Markdown Lens')
  outputChannel.appendLine(message)
}

/** Dispose the output channel, if one was ever created. */
export function disposeOutputChannel(): void {
  outputChannel?.dispose()
  outputChannel = undefined
}

/**
 * Stand-in for a document too large to render.
 *
 * It names the escape explicitly. A user who opens a huge markdown file sees a
 * preview that refuses to render it, and the whole reason this guard exists is
 * that the extension owns .md by default - so the message that replaces the
 * document has to say how to get to an editor that will open it.
 */
function oversizeNotice(bytes: number): string {
  const mb = (bytes / (1024 * 1024)).toFixed(1)
  const limit = MAX_RENDER_BYTES / (1024 * 1024)
  return (
    `<div class="markdown-lens__render-error">` +
    `<p><strong>This document is too large to preview.</strong></p>` +
    `<p>It is ${escapeHtml(mb)} MB; the preview renders files up to ${limit} MB. ` +
    `Rendering it would freeze the editor.</p>` +
    `<p>Use <em>Markdown Lens: Open Source in Text Editor</em> ` +
    `(the toolbar button above, or Alt+Shift+O) to edit the file as text.</p>` +
    `</div>`
  )
}

function escapeHtml(content: string): string {
  return content
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Fresh nonce per webview shell (i.e. per PreviewSession, not per render).
 *
 * `randomBytes`, not `Math.random`: the README and the CSP advertise the nonce
 * as a security property, and `Math.random` is a seeded PRNG whose internal
 * state can be recovered from a handful of outputs - a predictable nonce is not
 * a nonce. 24 bytes gives 192 bits, base64-encoded without padding concerns.
 */
export function createNonce(): string {
  return randomBytes(24).toString('base64')
}

/* -------------------------------------------------------------------------- */
/* Standalone preview panels                                                   */
/* -------------------------------------------------------------------------- */

export const PREVIEW_VIEW_TYPE = 'markdown-lens.preview'

interface PreviewPanelRecord {
  panel: vscode.WebviewPanel
  session: PreviewSession
}

const panels = new Map<string, PreviewPanelRecord>()

/**
 * Every live session, regardless of which path created it. Panels created by
 * openPreviewForDocument are also in `panels`, but custom-editor sessions are
 * not - so `panels` alone is not a complete view of what needs disposing on
 * deactivate. Sessions register here on construction and unregister on dispose.
 */
const liveSessions = new Set<PreviewSession>()

/** Track a session so deactivate() can dispose it whichever path created it. */
export function registerSession(session: PreviewSession): void {
  liveSessions.add(session)
}

/** Stop tracking a session that has already been disposed by its own panel. */
export function unregisterSession(session: PreviewSession): void {
  liveSessions.delete(session)
}

/** The session whose webview currently has focus, if any. */
let activeSession: PreviewSession | undefined

/** Session for the focused webview, used by the toggle commands. */
export function getActiveSession(): PreviewSession | undefined {
  return activeSession
}

/**
 * Record which session owns focus and keep the context key in sync. Exported so
 * the custom editor provider shares one registry with the standalone panels.
 */
export function setActiveSession(session: PreviewSession | undefined): void {
  activeSession = session
  void vscode.commands.executeCommand(
    'setContext',
    FOCUS_CONTEXT_KEY,
    session !== undefined,
  )
}

/** Clear the active session only if it is still `session`. */
export function clearActiveSession(session: PreviewSession): void {
  if (activeSession === session) {
    setActiveSession(undefined)
  }
}

export interface OpenPreviewOptions {
  beside?: boolean
}

/** Open (or reveal) a preview panel for a document. */
export async function openPreviewForDocument(
  document: vscode.TextDocument,
  extensionUri: vscode.Uri,
  options: OpenPreviewOptions = {},
): Promise<void> {
  const key = document.uri.toString()
  const existing = panels.get(key)
  if (existing) {
    // Honour the requested column: "to the Side" on an already-open preview
    // should move it, not just re-focus wherever it happens to sit.
    existing.panel.reveal(
      options.beside ? vscode.ViewColumn.Beside : existing.panel.viewColumn,
    )
    return
  }

  const column = options.beside
    ? vscode.ViewColumn.Beside
    : (vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One)

  const panel = vscode.window.createWebviewPanel(
    PREVIEW_VIEW_TYPE,
    `Preview ${path.basename(document.uri.fsPath)}`,
    { viewColumn: column, preserveFocus: true },
    {
      enableScripts: true,
      // The webview persists its own scroll position via getState/setState,
      // so there is nothing worth keeping a hidden renderer alive for.
      retainContextWhenHidden: false,
    },
  )

  const session = new PreviewSession(
    panel.webview,
    document,
    extensionUri,
    focused => {
      if (focused) {
        setActiveSession(session)
      } else {
        clearActiveSession(session)
      }
    },
  )

  panels.set(key, { panel, session })
  session.setFocused(panel.active)

  // Both subscriptions are captured and disposed with the panel, matching the
  // `disposables` discipline inside PreviewSession. `onDidDispose` disposes the
  // listeners rather than itself relying on the panel being collected.
  const viewStateSub = panel.onDidChangeViewState(() => {
    session.setFocused(panel.active)
  })

  registerSession(session)

  const disposeSub = panel.onDidDispose(() => {
    panels.delete(key)
    clearActiveSession(session)
    unregisterSession(session)
    session.dispose()
    viewStateSub.dispose()
    disposeSub.dispose()
  })
}

/** Dispose every open preview panel. Called on deactivate. */
export function disposeAllPanels(): void {
  for (const { panel } of panels.values()) {
    panel.dispose()
  }
  panels.clear()
  // Custom-editor sessions never enter `panels`, and their panels are owned by
  // VS Code rather than by us - so dispose the sessions directly. Disposing a
  // session twice is safe; the panel-owned path removes itself from the set
  // first, leaving only sessions nothing else has torn down.
  for (const session of [...liveSessions]) {
    session.dispose()
  }
  liveSessions.clear()
}
