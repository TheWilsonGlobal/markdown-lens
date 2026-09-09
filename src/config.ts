/** Reads the `markdown-lens.*` settings. */
import * as vscode from 'vscode'
import type { PreviewSettings } from './preview/messages'
import { MD_PLUGINS, isMdPluginName } from './render/plugins'

export const CONFIG_SECTION = 'markdown-lens'

/** Read the current settings, scoped to `resource` when one is available. */
export function readSettings(resource?: vscode.Uri): PreviewSettings {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION, resource)

  const rawPlugins = config.get<string[]>('enabledPlugins', [...MD_PLUGINS])
  // Drop unknown names rather than passing them to markdown-it, where they
  // would be silently ignored anyway.
  const enabledPlugins = rawPlugins.filter(isMdPluginName)

  return {
    enabledPlugins,
    theme: config.get<'auto' | 'light' | 'dark'>('theme', 'auto'),
    centered: config.get<boolean>('centered', true),
    hideSidebar: config.get<boolean>('hideSidebar', false),
    scrollSync: config.get<boolean>('scrollSync', true),
  }
}

/** True when a configuration change event touches our settings. */
export function affectsSettings(
  event: vscode.ConfigurationChangeEvent,
  resource?: vscode.Uri,
): boolean {
  return event.affectsConfiguration(CONFIG_SECTION, resource)
}
