/**
 * The message protocol between the extension host and the webview.
 *
 * FIXED CONTRACT: both bundles import these types. Neither side may change a
 * message shape unilaterally.
 *
 * This module must not import `vscode` - the webview bundle includes it.
 */

/** Preview theme after `auto` has been resolved against the VS Code theme. */
export type PreviewTheme = 'light' | 'dark'

/** User settings forwarded to the webview on every update. */
export interface PreviewSettings {
  /** Names of the enabled markdown-it plugins. */
  enabledPlugins: string[]
  /** Raw theme setting, before resolution. */
  theme: 'auto' | 'light' | 'dark'
  /** Constrain content to a centered column. */
  centered: boolean
  /** Start with the outline sidebar collapsed. */
  hideSidebar: boolean
  /** Sync scrolling between editor and preview. */
  scrollSync: boolean
}

/** Names of the commands the host can forward to the webview. */
export type WebviewCommandName = 'toggleSide' | 'toggleCentered' | 'toggleTheme'

/** Full re-render. `version` increases monotonically per panel. */
export interface UpdateMessage {
  type: 'update'
  html: string
  /**
   * The unmodified document text, for the webview's raw/rendered toggle.
   *
   * Frontmatter is deliberately NOT stripped: `html` is rendered from the
   * post-strip text, but the raw view exists to show the file as it is on
   * disk, which is what md-reader's raw toggle shows. The two fields are
   * therefore intentionally not derived from the same string.
   *
   * This ships the document twice per update. That is accepted for
   * correctness - see the size note in the report.
   */
  markdown: string
  settings: PreviewSettings
  theme: PreviewTheme
  version: number
}

/** Ask the webview to scroll to the element for a 0-based source line. */
export interface ScrollToLineMessage {
  type: 'scrollToLine'
  line: number
}

/** Forward a keybinding/command to the webview. */
export interface CommandMessage {
  type: 'command'
  name: WebviewCommandName
}

/** Host -> webview. */
export type HostToWebviewMessage =
  UpdateMessage | ScrollToLineMessage | CommandMessage

/** Webview finished booting; the host replies with the first `update`. */
export interface ReadyMessage {
  type: 'ready'
}

/** The webview scrolled; ask the host to reveal the matching editor line. */
export interface RevealLineMessage {
  type: 'revealLine'
  line: number
}

/** A link was clicked. The host decides how to handle it. */
export interface OpenLinkMessage {
  type: 'openLink'
  href: string
}

/** Copy text to the clipboard via the host. */
export interface CopyMessage {
  type: 'copy'
  text: string
}

/**
 * Leave the preview and open the document's raw text in the built-in editor.
 *
 * The webview cannot do this itself: swapping the editor for a URI is a host
 * capability. This exists because the extension registers as the DEFAULT editor
 * for markdown, so without a visible exit a user has no in-product way back to
 * an editable buffer.
 */
export interface OpenSourceMessage {
  type: 'openSource'
}

/** Webview -> host. */
export type WebviewToHostMessage =
  | ReadyMessage
  | RevealLineMessage
  | OpenLinkMessage
  | CopyMessage
  | OpenSourceMessage
