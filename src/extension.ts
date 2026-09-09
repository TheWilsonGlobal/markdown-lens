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
    registerWebviewCommand('markdown-lens.toggleSide', 'toggleSide'),
    registerWebviewCommand('markdown-lens.toggleCentered', 'toggleCentered'),
    registerWebviewCommand('markdown-lens.toggleTheme', 'toggleTheme'),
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
