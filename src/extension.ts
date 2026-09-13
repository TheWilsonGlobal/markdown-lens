/** Extension entry point: registers the custom editor and the commands. */
import * as vscode from 'vscode'
import { MarkdownViewerEditorProvider } from './preview/custom-editor'
import {
  disposeAllPanels,
  disposeOutputChannel,
  getActiveSession,
  openPreviewForDocument,
} from './preview/panel'
import type { WebviewCommandName } from './preview/messages'

/** Language ids we treat as markdown. */
const MARKDOWN_LANGUAGES = new Set(['markdown', 'mdx'])

/** File extensions we treat as markdown when the language id is unhelpful. */
const MARKDOWN_EXTENSIONS = /\.(md|mdx|mkd|markdown)$/i

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(MarkdownViewerEditorProvider.register(context))

  const openPreview = async (
    resource: vscode.Uri | undefined,
    beside: boolean,
  ): Promise<void> => {
    const document = await resolveDocument(resource)
    if (!document) {
      void vscode.window.showInformationMessage(
        'Markdown Lens: open a Markdown file first.',
      )
      return
    }
    await openPreviewForDocument(document, context.extensionUri, { beside })
  }

  context.subscriptions.push(
    vscode.commands.registerCommand(
      'markdown-lens.openPreview',
      (resource?: vscode.Uri) => openPreview(resource, false),
    ),
    vscode.commands.registerCommand(
      'markdown-lens.openPreviewToSide',
      (resource?: vscode.Uri) => openPreview(resource, true),
    ),
    vscode.commands.registerCommand(
      'markdown-lens.openSource',
      (resource?: vscode.Uri) => openSource(resource),
    ),
    registerWebviewCommand('markdown-lens.toggleSide', 'toggleSide'),
    registerWebviewCommand('markdown-lens.toggleCentered', 'toggleCentered'),
    registerWebviewCommand('markdown-lens.toggleTheme', 'toggleTheme'),
  )
}

/**
 * Open the document's raw text in the built-in editor.
 *
 * This extension registers itself with `"priority": "default"`, so opening any
 * markdown file lands in the rendered preview. Without this command the only
 * ways back to an editable buffer are "Reopen Editor With..." and a manual
 * `workbench.editorAssociations` entry - both discoverable only by users who
 * already know VS Code well. The webview's raw toggle does NOT count: it shows
 * the source in a non-editable <pre>, so it looks like the exit while
 * consuming the attempt to find one.
 *
 * `vscode.openWith` with the built-in `default` view type is what actually
 * bypasses our own registration; plain `vscode.open` would re-enter the custom
 * editor and appear to do nothing.
 */
async function openSource(resource: vscode.Uri | undefined): Promise<void> {
  // The editor-title button passes a resource. The palette and the keybinding
  // do not, so fall back to whichever preview currently holds focus.
  const target = resource ?? getActiveSession()?.uri
  if (!target) {
    void vscode.window.showInformationMessage(
      'Markdown Lens: no Markdown document is active.',
    )
    return
  }

  await vscode.commands.executeCommand(
    'vscode.openWith',
    target,
    'default',
    // Beside would strand the preview and the source in separate columns on
    // every invocation; the user asked to edit this file, so replace in place.
    vscode.ViewColumn.Active,
  )
}

/** Commands that simply forward to the focused webview. */
function registerWebviewCommand(
  commandId: string,
  name: WebviewCommandName,
): vscode.Disposable {
  return vscode.commands.registerCommand(commandId, () => {
    getActiveSession()?.sendCommand(name)
  })
}

/**
 * Find the document to preview: an explicit resource (the editor-title button
 * passes one), otherwise the active editor.
 */
async function resolveDocument(
  resource: vscode.Uri | undefined,
): Promise<vscode.TextDocument | undefined> {
  if (resource) {
    return vscode.workspace.openTextDocument(resource)
  }

  const editor = vscode.window.activeTextEditor
  if (!editor) {
    return undefined
  }

  const { document } = editor
  if (
    MARKDOWN_LANGUAGES.has(document.languageId) ||
    MARKDOWN_EXTENSIONS.test(document.uri.fsPath)
  ) {
    return document
  }

  return undefined
}

export function deactivate(): void {
  disposeAllPanels()
  disposeOutputChannel()
}
