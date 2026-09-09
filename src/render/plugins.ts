/** The 13 toggleable plugin names, ported from md-reader's config/md-plugins.ts. */
export const MD_PLUGINS = [
  'Emoji',
  'Sup',
  'Sub',
  'TOC',
  'Ins',
  'Mark',
  'Katex',
  'Mermaid',
  'Abbr',
  'Deflist',
  'Footnote',
  'TaskLists',
  'Alert',
] as const

export type MdPluginName = (typeof MD_PLUGINS)[number]

/** Type guard for values arriving from user settings. */
export function isMdPluginName(value: string): value is MdPluginName {
  return (MD_PLUGINS as readonly string[]).includes(value)
}
