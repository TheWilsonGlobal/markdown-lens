/** Resolves the effective preview theme from settings + VS Code's theme. */
import * as vscode from 'vscode'
import type { PreviewSettings, PreviewTheme } from './messages'

/** Map VS Code's active colour theme onto light/dark. */
export function themeFromColorTheme(
  colorTheme: vscode.ColorTheme = vscode.window.activeColorTheme,
): PreviewTheme {
  switch (colorTheme.kind) {
    case vscode.ColorThemeKind.Dark:
    case vscode.ColorThemeKind.HighContrast:
      return 'dark'
    default:
      return 'light'
  }
}

/** Resolve the `auto | light | dark` setting to a concrete theme. */
export function resolveTheme(settings: PreviewSettings): PreviewTheme {
  if (settings.theme === 'auto') {
    return themeFromColorTheme()
  }
  return settings.theme
}
