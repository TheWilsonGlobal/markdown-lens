/**
 * Stamps `data-line="<0-based source line>"` onto top-level block tokens so the
 * webview can map rendered elements back to editor lines for scroll sync.
 */
import type MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'

export const SOURCE_LINE_ATTR = 'data-line'

/**
 * Tokens whose rendered output is a self-contained block but which markdown-it
 * renders through a dedicated rule rather than `renderToken`.
 */
const SELF_RENDERED = new Set(['fence', 'code_block', 'html_block'])

export default function SourceLinePlugin(md: MarkdownIt): void {
  md.core.ruler.push('markdown_lens_source_line', state => {
    let depth = 0

    for (const token of state.tokens as Token[]) {
      // Only top-level blocks are stamped: nested tokens would produce
      // duplicate, ambiguous scroll targets.
      if (token.nesting === -1) {
        depth += token.nesting
      }

      const isTopLevel = depth === 0

      if (isTopLevel && token.block && token.map) {
        if (token.nesting === 1 || token.nesting === 0) {
          token.attrSet(SOURCE_LINE_ATTR, String(token.map[0]))
        }
      }

      if (token.nesting === 1) {
        depth += token.nesting
      }
    }

    return true
  })

  // `fence`, `code_block` and `html_block` bypass `renderToken`, so their
  // attributes would be dropped. Wrap those renderers to inject the attribute.
  for (const rule of SELF_RENDERED) {
    const original = md.renderer.rules[rule]
    md.renderer.rules[rule] = (tokens, idx, options, env, self) => {
      const token = tokens[idx]
      const line = token.attrGet(SOURCE_LINE_ATTR)
      const rendered = original
        ? original(tokens, idx, options, env, self)
        : self.renderToken(tokens, idx, options)

      if (line === null || !rendered.startsWith('<')) {
        return rendered
      }
      // Only real elements can carry an attribute. Comments (<!-- -->),
      // doctypes (<!DOCTYPE>), CDATA (<![CDATA[]]>) and processing
      // instructions (<?php ?>) have no attribute slot, and splicing before
      // their first '>' destroys the terminator - a mangled '-->' makes the
      // browser swallow every following block.
      if (!/^<[a-zA-Z]/.test(rendered)) {
        return rendered
      }
      // Inject into the first tag only, and only when the renderer has not
      // already emitted the attribute itself.
      if (rendered.slice(0, rendered.indexOf('>')).includes(SOURCE_LINE_ATTR)) {
        return rendered
      }
      const insertAt = rendered.indexOf('>')
      if (insertAt < 0) {
        return rendered
      }
      const selfClosing = rendered[insertAt - 1] === '/'
      const cut = selfClosing ? insertAt - 1 : insertAt
      return `${rendered.slice(0, cut)} ${SOURCE_LINE_ATTR}="${line}"${rendered.slice(cut)}`
    }
  }
}
