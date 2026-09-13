/**
 * The markdown rendering pipeline, ported from md-reader's src/core/markdown.ts.
 *
 * DESIGN CONSTRAINT: this module (and everything under src/render/) must stay
 * free of `vscode` imports so it can be unit tested and bundled into the
 * webview. Anything host-specific belongs in src/preview/.
 */
import hljs from 'highlight.js'
import MarkdownIt from 'markdown-it'
import type { Options as MarkdownItOptions } from 'markdown-it'
import { escapeHtml } from 'markdown-it/lib/common/utils.mjs'
import mSub from 'markdown-it-sub'
import mSup from 'markdown-it-sup'
import mIns from 'markdown-it-ins'
import mAbbr from 'markdown-it-abbr'
import mMark from 'markdown-it-mark'
import mEmoji from 'markdown-it-emoji'
import mDeflist from 'markdown-it-deflist'
import mFootnote from 'markdown-it-footnote'
import mTaskLists from 'markdown-it-task-lists'
import mToc from 'markdown-it-table-of-contents'
import mKatex from '@traptitech/markdown-it-katex'
import mMultimdTable from 'markdown-it-multimd-table'
import mAlert from './alert'
import mGraphvizBlock from './graphviz-block'
import mSourceLine from './source-line'
import mResourceUri, { type ResourceEnv } from './resource-uri'
import { MD_PLUGINS, type MdPluginName } from './plugins'

export type PreviewTheme = 'light' | 'dark'

export interface MdOptions {
  /** Extra markdown-it options merged over the defaults. */
  config?: MarkdownItOptions
  /** Which of the 13 toggleable plugins to install. */
  plugins?: readonly string[]
  /** Resolved (never `auto`) theme, used for the Mermaid client theme. */
  theme?: PreviewTheme
  /** Stamp `data-line` attributes for scroll sync. Defaults to true. */
  sourceLine?: boolean
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type PluginEntry = any[]
type PluginFactory = (options: MdOptions) => PluginEntry
type Plugins = Record<string, PluginEntry | PluginFactory>

/**
 * Plugin table. Values are `[plugin, ...args]`, or a factory when the plugin
 * needs the render options (Mermaid needs the theme).
 */
const PLUGINS: Plugins = {
  Emoji: [mEmoji],
  Sub: [mSub],
  Sup: [mSup],
  Ins: [mIns],
  Abbr: [mAbbr],
  Katex: [mKatex],
  Mermaid: () => [mermaidNoop],
  Mark: [mMark],
  Deflist: [mDeflist],
  Footnote: [mFootnote],
  TaskLists: [mTaskLists],
  TOC: [mToc],
  Alert: [mAlert],
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Mermaid is rendered client-side in the webview, so the host installs no
 * mermaid plugin of its own. The actual fence handling (both mermaid and the
 * DOT override) lives in graphviz-block, which is installed afterwards exactly
 * as in the source. This placeholder keeps the plugin table shape and the
 * `plugins.includes('Mermaid')` gate honest.
 */
function mermaidNoop(): void {
  /* intentionally empty - see comment above */
}

/** The copy button markup, appended INSIDE the `<pre>` as the source does. */
const COPY_BUTTON =
  // aria-label, not just title: both icons inside are aria-hidden, so the
  // accessible name is the only thing a screen reader has to go on - and the
  // webview swaps this label to "Copied" as the success cue (see handleCopy).
  '<button class="markdown-lens__btn markdown-lens__btn--copy" title="Copy" aria-label="Copy code" type="button">' +
  '<svg class="icon-copy" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 225 225" aria-hidden="true">' +
  '<path d="M9,189.78V98.22A26.22,26.22,0,0,1,35.22,72h91.56A26.22,26.22,0,0,1,153,98.22v91.56A26.22,26.22,0,0,1,126.78,216H35.22A26.22,26.22,0,0,1,9,189.78Zm18-85.65v79.74A14.13,14.13,0,0,0,41.13,198h79.74A14.13,14.13,0,0,0,135,183.87V104.13A14.13,14.13,0,0,0,120.87,90H41.13A14.13,14.13,0,0,0,27,104.13Z"/>' +
  '<path d="M54,117h54a9,9,0,0,1,9,9h0a9,9,0,0,1-9,9H54a9,9,0,0,1-9-9h0A9,9,0,0,1,54,117Z"/>' +
  '<rect x="45" y="153" width="72" height="18" rx="9"/>' +
  '<path d="M72,54V36.43A27.43,27.43,0,0,1,99.43,9h90.09A26.47,26.47,0,0,1,216,35.48v90.09A27.43,27.43,0,0,1,188.57,153H171a9,9,0,0,1-9-9h0a9,9,0,0,1,9-9h13.32A13.67,13.67,0,0,0,198,121.32V40.68A13.67,13.67,0,0,0,184.32,27H103.68A13.67,13.67,0,0,0,90,40.68V54a9,9,0,0,1-9,9h0A9,9,0,0,1,72,54Z"/>' +
  '</svg>' +
  '<svg class="icon-success" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<path d="m939.75146667 218.688c-26.9984-26.99946667-70.77226667-26.99946667-97.77066667 0l-439.97333333 439.97226667-219.98613334-219.98613334c-26.99946667-26.99946667-70.77333333-26.99946667-97.77173333 0s-26.99946667 70.77333333 0 97.77066667l268.87146667 268.87146667c.7776.77866667 1.53493333 1.49546667 2.27626666 2.16426666 27.1296 24.80746667 69.24053333 24.09066667 95.49546667-2.16426666l488.85653333-488.85653334c27.00053333-26.99946667 27.00053333-70.77333333.00106667-97.77173333z"/>' +
  '</svg>' +
  '</button>'

/**
 * Build a configured MarkdownIt instance.
 *
 * markdown-it options and plugin install order are the source's, verbatim:
 * multimd-table first and unconditionally, then the enabled toggleable plugins,
 * then graphviz-block last (only when Mermaid is enabled) so it can override
 * mermaid fences whose body is DOT.
 */
export function initRender(options: MdOptions = {}): MarkdownIt {
  const { config = {}, plugins = [...MD_PLUGINS], sourceLine = true } = options

  const md = new MarkdownIt({
    html: true,
    breaks: false,
    linkify: true,
    xhtmlOut: true,
    typographer: true,
    highlight(str: string, language: string) {
      if (language && hljs.getLanguage(language)) {
        try {
          // Escaped although hljs.getLanguage() has already vouched for this
          // token: that guard is a third-party lookup table, not an output
          // encoder, and it is the only thing standing between an untrusted
          // info string and an attribute value. Escaping here costs nothing and
          // stops the guarantee from depending on highlight.js internals.
          return `<pre class="hljs-pre markdown-lens__code-block"><code class="hljs" lang="${escapeHtml(
            language,
          )}">${
            hljs.highlight(str, { language, ignoreIllegals: true }).value
          }</code>${COPY_BUTTON}</pre>`
        } catch (err) {
          console.error(err)
          return 'parse error'
        }
      }
      const code = escapeHtml(str)
      // `language` is the fence info string: attacker-controlled text from the
      // document. markdown-it hands it over via unescapeAll(), which DECODES
      // entities and never re-escapes, so both `txt"><style>...` and its
      // entity-encoded form arrive here with a live quote in them. Interpolated
      // raw, that quote closes the class attribute and everything after it
      // becomes sibling markup - and with `style-src 'unsafe-inline'` an
      // injected <style> element then applies. The highlighted branch above is
      // safe only incidentally (hljs.getLanguage() rejects quote-bearing
      // tokens, so they fall through to here); this is the branch that needs
      // the escape. See the regression tests in test/markdown.test.ts.
      return `<pre class="hljs-pre markdown-lens__code-block"><code class="hljs ${escapeHtml(
        language,
      )}">${code}</code>${COPY_BUTTON}</pre>`
    },
    ...config,
  })

  // parse email
  md.linkify.set({ fuzzyEmail: true })
  // builtin plugins
  md.use(mMultimdTable)

  // custom plugins
  for (const name of plugins) {
    const entry = PLUGINS[name]
    const resolved = typeof entry === 'function' ? entry(options) : entry
    if (resolved) {
      md.use(resolved[0], ...resolved.slice(1))
    }
  }

  if (plugins.includes('Mermaid')) {
    // Install after diagram plugins so Graphviz can override Mermaid fences
    // when the block content is actually DOT syntax.
    md.use(mGraphvizBlock)
  }

  if (sourceLine) {
    md.use(mSourceLine)
  }

  // Local image rewriting reads its resolver from the render env, so one
  // instance can serve documents living in different directories.
  md.use(mResourceUri)

  return md
}

/**
 * The frontmatter regex. This deliberately DIVERGES from md-reader's
 * `/^---[\s\S]+?---\n/`, which had two bugs that matter more in an editor than
 * they did in a browser:
 *
 *   1. CRLF files were never stripped at all - the frontmatter rendered as a
 *      visible `<h2>`. On Windows that is the common case, not the edge case.
 *   2. A document opening with a thematic break (`---\n\n# Body\n\n---\n`)
 *      matched end-to-end and rendered as the empty string, silently
 *      destroying the whole document.
 *
 * The shape, left to right: an opening fence alone on its line; a first body
 * line that is NOT blank (real frontmatter opens with a YAML key - `---`
 * followed by a blank line is a CommonMark thematic break, which is what fixes
 * bug 2); a lazy body of lines that are not themselves a closing fence; and a
 * closing fence alone on its line or at EOF. `[ \t]*` tolerates trailing
 * whitespace on either fence, and every newline is `\r?\n` (bug 1).
 *
 * The nested quantifier is guarded by a lookahead that fails fast, so there is
 * no catastrophic backtracking: a 300KB unterminated block rejects in under a
 * millisecond.
 */
const FRONTMATTER_REGEX =
  /^---[ \t]*\r?\n(?![ \t]*\r?\n)(?:(?!---[ \t]*(?:\r?\n|$))[\s\S])+?---[ \t]*(?:\r?\n|$)/

/**
 * Strip a leading YAML frontmatter block. Anchored at the start of the string,
 * so a `---` fence mid-document is left alone.
 */
export function removeFrontmatter(content: string): string {
  return content.replace(FRONTMATTER_REGEX, '')
}

/** Render markdown to the HTML described by the webview contract. */
export function render(
  code: string,
  options: MdOptions = {},
  env: ResourceEnv = {},
): string {
  const md = initRender(options)
  return md.render(removeFrontmatter(code), env)
}

export { MD_PLUGINS }
export type { MdPluginName, ResourceEnv }
export default initRender
