/**
 * Covers the attribute-injection arithmetic in the source-line plugin, in
 * particular the self-closing-tag offset, which is off-by-one-prone: inserting
 * at `indexOf('>')` on a `<hr />` would produce `<hr /data-line="0">`.
 */
import { describe, it, expect } from 'vitest'
import MarkdownIt from 'markdown-it'
import SourceLinePlugin, { SOURCE_LINE_ATTR } from '../src/render/source-line'

function renderWith(markdown: string, options = {}): string {
  const md = new MarkdownIt({ html: true, ...options })
  md.use(SourceLinePlugin)
  return md.render(markdown)
}

describe('SourceLinePlugin', () => {
  it('stamps the 0-based source line on top-level blocks', () => {
    const html = renderWith('first\n\nsecond')
    expect(html).toContain(`<p ${SOURCE_LINE_ATTR}="0">`)
    expect(html).toContain(`<p ${SOURCE_LINE_ATTR}="2">`)
  })

  it('stamps fences, which bypass renderToken', () => {
    const html = renderWith('```js\nconst a = 1\n```')
    expect(html).toMatch(new RegExp(`<pre[^>]*${SOURCE_LINE_ATTR}="0"`))
  })

  it('stamps html_block without corrupting the tag', () => {
    const html = renderWith('<div>raw</div>')
    expect(html).toContain(`<div ${SOURCE_LINE_ATTR}="0">`)
  })

  it('inserts before the slash of a self-closing tag', () => {
    // The arithmetic under test: cut at indexOf('>') - 1 when the char before
    // '>' is '/', so the attribute lands inside the tag rather than after the
    // slash.
    const html = renderWith('<img src="a.png" />', { xhtmlOut: true })
    expect(html).toContain(`${SOURCE_LINE_ATTR}="0"`)
    expect(html).not.toContain(`/${SOURCE_LINE_ATTR}`)
    expect(html).toMatch(/\/>/)
  })

  it('does not stamp nested blocks, only the top-level container', () => {
    // Nested tokens would give the scroll-spy duplicate, ambiguous targets.
    const html = renderWith('- one\n- two')
    const matches = html.match(new RegExp(SOURCE_LINE_ATTR, 'g')) ?? []
    expect(matches).toHaveLength(1)
    expect(html).toContain(`<ul ${SOURCE_LINE_ATTR}="0">`)
  })

  it('does not emit the attribute twice on a single tag', () => {
    const html = renderWith('```\nplain\n```')
    const firstTag = html.slice(0, html.indexOf('>'))
    const matches = firstTag.match(new RegExp(SOURCE_LINE_ATTR, 'g')) ?? []
    expect(matches).toHaveLength(1)
  })

  it('numbers blocks after a multi-line block correctly', () => {
    const html = renderWith('```\na\nb\n```\n\ntail')
    expect(html).toContain(`<p ${SOURCE_LINE_ATTR}="5">`)
  })

  // html: true passes these through verbatim. They have no attribute slot, and
  // splicing before their first '>' destroys the terminator. The comment case
  // is the damaging one: a mangled '-->' makes the browser swallow every
  // following block, so a document silently loses content after a comment.
  it.each([
    ['comment', '<!-- a comment -->'],
    ['doctype', '<!DOCTYPE html>'],
    ['cdata', '<![CDATA[x]]>'],
    ['processing instruction', '<?php echo 1; ?>'],
  ])('leaves a raw %s untouched', (_label, raw) => {
    const html = renderWith(raw)
    expect(html).toContain(raw)
    expect(html).not.toContain(SOURCE_LINE_ATTR)
  })

  it('keeps content after a raw comment intact', () => {
    const html = renderWith('<!-- lead -->\n\nvisible tail')
    expect(html).toContain('<!-- lead -->')
    expect(html).toContain('visible tail')
  })

  it('still stamps a genuine raw element block', () => {
    // The guard must reject only non-elements, not all raw HTML.
    const html = renderWith('<div>raw</div>')
    expect(html).toContain(`<div ${SOURCE_LINE_ATTR}="0">`)
  })
})
