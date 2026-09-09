/**
 * CustomTextEditorProvider for markdown files.
 *
 * Registered with `"priority": "default"`, so opening a markdown file lands in
 * the rendered preview rather than the plain text editor. The text editor is
 * still one "Reopen Editor With... -> Text Editor" away, and a user who wants
 * it back permanently can say so in `workbench.editorAssociations`.
 */
import * as vscode from 'vscode'
import {
  PreviewSession,
  setActiveSession,
  clearActiveSession,
  registerSession,
  unregisterSession,
} from './panel'

export const CUSTOM_EDITOR_VIEW_TYPE = 'markdown-lens.editor'

export class MarkdownViewerEditorProvider
  implements vscode.CustomTextEditorProvider
{
  constructor(private readonly extensionUri: vscode.Uri) {}

  static register(context: vscode.ExtensionContext): vscode.Disposable {
    const provider = new MarkdownViewerEditorProvider(context.extensionUri)
    return vscode.window.registerCustomEditorProvider(
      CUSTOM_EDITOR_VIEW_TYPE,
      provider,
      {
        webviewOptions: { retainContextWhenHidden: false },
        supportsMultipleEditorsPerDocument: true,
      },
    )
  }

  resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
  ): void {
    const session = new PreviewSession(
      webviewPanel.webview,
      document,
      this.extensionUri,
      focused => {
        if (focused) {
          setActiveSession(session)
        } else {
          clearActiveSession(session)
        }
      },
    )

    session.setFocused(webviewPanel.active)

    // Custom-editor panels are owned by VS Code, so this session would
    // otherwise be invisible to deactivate().
    registerSession(session)

    // Captured and disposed with the panel, matching the `disposables`
    // discipline inside PreviewSession.
    const viewStateSub = webviewPanel.onDidChangeViewState(() => {
      session.setFocused(webviewPanel.active)
    })

    const disposeSub = webviewPanel.onDidDispose(() => {
      clearActiveSession(session)
      unregisterSession(session)
      session.dispose()
      viewStateSub.dispose()
      disposeSub.dispose()
    })
  }
}
