/**
 * Heading slug generation, ported from md-reader's `getDecodeContent`
 * (src/main.ts). Shared by the extension host and the webview bundle, so this
 * module must stay free of both `vscode` and DOM dependencies.
 */

/**
 * Mutable cache of slugs already handed out. Ported verbatim from the source:
 * the value is a counter that starts at 1 and is post-incremented on every
 * collision.
 */
export type IdCache = Record<string, number>

/**
 * Produce a unique slug for a heading's text content.
 *
 * The algorithm is the source's, quirks included:
 *
 * - the base key is `encodeURIComponent(content.toLowerCase().replace(/\s+/g, '-'))`
 * - on collision it recurses with `` `${key}-${idCache[key]++}` ``, so the first
 *   duplicate of `foo` becomes `foo-1` and bumps `foo`'s counter to 2, the next
 *   duplicate tries `foo-2`, and so on
 * - because the suffixed key is itself looked up recursively, a document that
 *   already contains a literal `foo-1` heading will push the duplicate further
 *   down the chain rather than colliding
 */
export function getDecodeContent(content: string, idCache: IdCache): string {
  const unique = (key: string): string => {
    if (key in idCache) {
      return unique(`${key}-${idCache[key]++}`)
    }
    idCache[key] = 1
    return key
  }

  return unique(encodeURIComponent(content.toLowerCase().replace(/\s+/g, '-')))
}

/**
 * Convenience wrapper for callers that want to slug a whole list of headings
 * with one shared cache.
 */
export function slugify(contents: string[]): string[] {
  const idCache: IdCache = {}
  return contents.map(content => getDecodeContent(content, idCache))
}

/** Create an empty slug cache. */
export function createIdCache(): IdCache {
  return {}
}

/**
 * Produce a GitHub-flavoured heading slug.
 *
 * This is NOT the id the preview assigns - `getDecodeContent` owns that, and
 * changing it would move every existing anchor. It exists because the anchors
 * people actually write in a `.md` file are the ones GitHub's renderer would
 * have produced (hand-written tables of contents, links pasted from a repo
 * page), and those never match the percent-encoded form. `resolveAnchor` uses
 * it as a fallback so `[Intro](#intro)` and `#extension-hub--cgitdwkextension-hub`
 * both find their heading.
 *
 * The algorithm is GitHub's: lowercase, drop everything that is not a word
 * character, a hyphen or a space, then turn spaces into hyphens. Note the
 * ordering - punctuation is removed BEFORE spaces become hyphens, so
 * `C:\Git\DWK` collapses to `cgitdwk` rather than growing separators.
 */
export function githubSlug(content: string): string {
  return content
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\w\- ]+/gu, '')
    .replace(/ /g, '-')
}
