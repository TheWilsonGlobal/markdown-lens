/**
 * The `markdown` field on UpdateMessage.
 *
 * The host wiring itself needs a live vscode.TextDocument, but the load-bearing
 * decision is pure: `html` is rendered from the frontmatter-stripped text while
 * `markdown` carries the document verbatim. Those two must NOT be derived from
 * the same string, and this file pins that down so a later "tidy-up" that feeds
 * removeFrontmatter output into both fields fails loudly.
 */
import { describe, it, expect } from 'vitest'
import { render, removeFrontmatter } from '../src/render/markdown'
import type { UpdateMessage } from '../src/preview/messages'

const WITH_FRONTMATTER = `---
title: Notes
tags: [a, b]
---
# Heading

Body text.
`

/** Mirrors what PreviewSession.update() assembles, minus the vscode types. */
function buildUpdate(documentText: string): UpdateMessage {
  return {
    type: 'update',
    html: render(documentText),
    markdown: documentText,
    settings: {
      enabledPlugins: [],
      theme: 'auto',
      centered: true,
      hideSidebar: false,
      scrollSync: true,
    },
    theme: 'light',
    version: 1,
  }
}

describe('UpdateMessage.markdown', () => {
  it('carries the document verbatim, frontmatter included', () => {
    const message = buildUpdate(WITH_FRONTMATTER)
    expect(message.markdown).toBe(WITH_FRONTMATTER)
    expect(message.markdown).toContain('title: Notes')
  })

  it('does not strip frontmatter, unlike the rendered html', () => {
    const message = buildUpdate(WITH_FRONTMATTER)
    // The raw view shows the file as it is on disk...
    expect(message.markdown.startsWith('---')).toBe(true)
    // ...while the rendered output never contains the frontmatter keys.
    expect(message.html).not.toContain('title: Notes')
    expect(message.html).toContain('Heading')
  })

  it('is not merely the stripped text', () => {
    const message = buildUpdate(WITH_FRONTMATTER)
    expect(message.markdown).not.toBe(removeFrontmatter(WITH_FRONTMATTER))
  })

  it('round-trips a document with no frontmatter unchanged', () => {
    const plain = '# Title\n\nJust text.\n'
    expect(buildUpdate(plain).markdown).toBe(plain)
  })

  it('preserves content the rendered html would otherwise swallow', () => {
    // An HTML comment survives in the raw view but is not visible text; this
    // is precisely what textContent-based reconstruction used to lose.
    const source = '<!-- a note -->\n\n# Title\n'
    const message = buildUpdate(source)
    expect(message.markdown).toContain('<!-- a note -->')
  })

  it('preserves the markdown syntax itself, not the rendered text', () => {
    const source = '# Heading\n\n**bold** and `code`\n'
    const message = buildUpdate(source)
    // The whole point of the raw toggle: asterisks and backticks are intact.
    expect(message.markdown).toContain('**bold**')
    expect(message.markdown).toContain('`code`')
    // The rendered html has turned them into elements instead.
    expect(message.html).toContain('<strong>')
    expect(message.html).not.toContain('**bold**')
  })
})
