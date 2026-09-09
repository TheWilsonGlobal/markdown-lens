/**
 * Ambient declarations for the markdown-it plugins that ship no types.
 *
 * Each is a standard markdown-it plugin: a function taking the MarkdownIt
 * instance (plus optional plugin options). Typing them as PluginSimple/
 * PluginWithOptions is enough for `md.use()` while keeping `noImplicitAny` on.
 */
declare module 'markdown-it-sub' {
  import type { PluginSimple } from 'markdown-it'
  const plugin: PluginSimple
  export default plugin
}

declare module 'markdown-it-sup' {
  import type { PluginSimple } from 'markdown-it'
  const plugin: PluginSimple
  export default plugin
}

declare module 'markdown-it-ins' {
  import type { PluginSimple } from 'markdown-it'
  const plugin: PluginSimple
  export default plugin
}

declare module 'markdown-it-abbr' {
  import type { PluginSimple } from 'markdown-it'
  const plugin: PluginSimple
  export default plugin
}

declare module 'markdown-it-mark' {
  import type { PluginSimple } from 'markdown-it'
  const plugin: PluginSimple
  export default plugin
}

// v2 ships the plugin as a single default export; the named `full`/`light`
// exports only exist from v3 onward.
declare module 'markdown-it-emoji' {
  import type { PluginWithOptions } from 'markdown-it'
  const plugin: PluginWithOptions
  export default plugin
}

declare module 'markdown-it-deflist' {
  import type { PluginSimple } from 'markdown-it'
  const plugin: PluginSimple
  export default plugin
}

declare module 'markdown-it-footnote' {
  import type { PluginSimple } from 'markdown-it'
  const plugin: PluginSimple
  export default plugin
}

declare module 'markdown-it-task-lists' {
  import type { PluginWithOptions } from 'markdown-it'
  const plugin: PluginWithOptions
  export default plugin
}

declare module 'markdown-it-table-of-contents' {
  import type { PluginWithOptions } from 'markdown-it'
  const plugin: PluginWithOptions
  export default plugin
}

declare module 'markdown-it-multimd-table' {
  import type { PluginWithOptions } from 'markdown-it'
  const plugin: PluginWithOptions
  export default plugin
}

declare module 'markdown-it-container' {
  import type { PluginWithParams } from 'markdown-it'
  const plugin: PluginWithParams
  export default plugin
}

declare module '@traptitech/markdown-it-katex' {
  import type { PluginWithOptions } from 'markdown-it'
  const plugin: PluginWithOptions
  export default plugin
}
