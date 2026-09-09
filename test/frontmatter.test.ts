import { describe, it, expect } from 'vitest'
import { removeFrontmatter } from '../src/render/markdown'

describe('removeFrontmatter', () => {
  it('strips a leading frontmatter block', () => {
    const input = '---\ntitle: Hello\ntags: [a, b]\n---\n# Heading\n'
    expect(removeFrontmatter(input)).toBe('# Heading\n')
  })

  it('leaves a document without frontmatter untouched', () => {
    const input = '# Heading\n\nSome text.\n'
    expect(removeFrontmatter(input)).toBe(input)
  })

  it('does NOT strip frontmatter-looking content mid-document', () => {
    const input = '# Heading\n\n---\ntitle: not frontmatter\n---\n\nBody.\n'
    expect(removeFrontmatter(input)).toBe(input)
  })

  it('does not treat a lone thematic break as frontmatter', () => {
    const input = 'Intro\n\n---\n\nOutro\n'
    expect(removeFrontmatter(input)).toBe(input)
  })

  it('strips only the first block when two are adjacent', () => {
    const input = '---\na: 1\n---\n---\nb: 2\n---\nBody\n'
    expect(removeFrontmatter(input)).toBe('---\nb: 2\n---\nBody\n')
  })

  // --- Divergences from md-reader, fixed deliberately -----------------------
  // md-reader's /^---[\s\S]+?---\n/ got both of these wrong. They are kept as
  // regression tests because "faithful to the source" and "correct" differ
  // here, and a future fidelity pass must not quietly reintroduce them.

  it('strips CRLF frontmatter (md-reader left it as a visible <h2>)', () => {
    const input = '---\r\ntitle: Hello\r\n---\r\n# Heading\r\n'
    expect(removeFrontmatter(input)).toBe('# Heading\r\n')
  })

  it('does not destroy a document that opens with a thematic break', () => {
    // The old regex matched this end-to-end and returned '', losing everything.
    const input = '---\n\n# Body\n\n---\n'
    expect(removeFrontmatter(input)).toBe(input)
  })

  it('does not destroy a CRLF document opening with a thematic break', () => {
    const input = '---\r\n\r\n# Body\r\n'
    expect(removeFrontmatter(input)).toBe(input)
  })

  // --- Fence shape ---------------------------------------------------------

  it('tolerates trailing whitespace on either fence', () => {
    expect(removeFrontmatter('---  \na: 1\n---  \nBody\n')).toBe('Body\n')
  })

  it('strips a block terminated by EOF rather than a newline', () => {
    expect(removeFrontmatter('---\na: 1\n---')).toBe('')
    expect(removeFrontmatter('---\r\na: 1\r\n---')).toBe('')
  })

  it('leaves an empty block alone (--- --- is two thematic breaks)', () => {
    const input = '---\n---\nBody\n'
    expect(removeFrontmatter(input)).toBe(input)
  })

  it('leaves an unterminated block alone', () => {
    const input = '---\na: 1\nb: 2\n'
    expect(removeFrontmatter(input)).toBe(input)
  })

  it('does not treat a four-dash rule as a fence', () => {
    const input = '----\na: 1\n----\nBody\n'
    expect(removeFrontmatter(input)).toBe(input)
  })

  it('keeps multi-line YAML values inside the block', () => {
    expect(removeFrontmatter('---\na: |\n  x\n  y\n---\nBody\n')).toBe('Body\n')
  })

  it('rejects a long unterminated block without backtracking', () => {
    // Nested quantifier: guard against catastrophic backtracking.
    const evil = '---\n' + 'a: 1\n'.repeat(50_000)
    const started = performance.now()
    expect(removeFrontmatter(evil)).toBe(evil)
    expect(performance.now() - started).toBeLessThan(250)
  })
})
