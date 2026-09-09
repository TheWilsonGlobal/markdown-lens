import { describe, it, expect } from 'vitest'
import {
  getDecodeContent,
  githubSlug,
  slugify,
  createIdCache,
} from '../src/render/slug'

describe('getDecodeContent', () => {
  it('lowercases and hyphenates whitespace', () => {
    expect(getDecodeContent('Hello World', createIdCache())).toBe('hello-world')
  })

  it('collapses runs of whitespace into a single hyphen', () => {
    expect(getDecodeContent('a   b\tc', createIdCache())).toBe('a-b-c')
  })

  it('percent-encodes non-ASCII content', () => {
    expect(getDecodeContent('Café', createIdCache())).toBe('caf%C3%A9')
  })

  it('suffixes duplicates, matching the source idCache[key]++ semantics', () => {
    expect(slugify(['Intro', 'Intro', 'Intro', 'Intro'])).toEqual([
      'intro',
      'intro-1',
      'intro-2',
      'intro-3',
    ])
  })

  it('keeps distinct headings distinct', () => {
    expect(slugify(['One', 'Two', 'One'])).toEqual(['one', 'two', 'one-1'])
  })

  it('recurses when the suffixed key is itself already taken', () => {
    // "intro-1" is claimed by a real heading before the duplicate needs it, so
    // the duplicate's first candidate collides and the algorithm recurses.
    expect(slugify(['Intro', 'Intro 1', 'Intro'])).toEqual([
      'intro',
      'intro-1',
      'intro-1-1',
    ])
  })
})

describe('githubSlug', () => {
  it('matches the slug GitHub generates for a punctuation-heavy heading', () => {
    // The heading that exposed the bug: a hand-written TOC in the document
    // linked `#extension-hub--cgitdwkextension-hub`, while the preview's own
    // id was the percent-encoded form, so the click resolved to nothing.
    expect(githubSlug('extension-hub — `C:\\Git\\DWK\\extension-hub`')).toBe(
      'extension-hub--cgitdwkextension-hub',
    )
  })

  it('lowercases and hyphenates spaces', () => {
    expect(githubSlug('Table of contents')).toBe('table-of-contents')
  })

  it('drops punctuation before turning spaces into hyphens', () => {
    expect(githubSlug('Free ranges / conventions')).toBe(
      'free-ranges--conventions',
    )
  })

  it('keeps non-ASCII letters rather than encoding them', () => {
    expect(githubSlug('Café Münster')).toBe('café-münster')
  })

  it('is stable under a leading or trailing space', () => {
    expect(githubSlug('  Issues found  ')).toBe('issues-found')
  })
})
