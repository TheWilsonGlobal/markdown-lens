/**
 * Rewrites local resource references (image `src`, and the `href` of links that
 * point at local files) so a webview can load them.
 *
 * Operates on the token stream rather than the rendered HTML: regexing HTML is
 * how you accidentally rewrite the contents of a code block.
 *
 * The actual URI mapping is injected as a callback so this module stays free of
 * `vscode` and remains unit-testable.
 */
import type MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'

/**
 * Maps a raw, document-relative reference to something the webview can load.
 * Return `undefined` to leave the reference untouched.
 */
export type ResourceResolver = (reference: string) => string | undefined

/** References that are already absolute or otherwise not ours to rewrite. */
const NON_LOCAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|data:)/i

/** True when a reference points at a local file relative to the document. */
export function isLocalReference(reference: string): boolean {
  if (!reference) {
    return false
  }
  return !NON_LOCAL.test(reference)
}

/**
 * Walk every token (including inline children) and rewrite image sources.
 */
export function rewriteImageSources(
  tokens: Token[],
  resolve: ResourceResolver,
): void {
  for (const token of tokens) {
    if (token.type === 'image') {
      const src = token.attrGet('src')
      if (src && isLocalReference(src)) {
        const resolved = resolve(src)
        if (resolved !== undefined) {
          token.attrSet('src', resolved)
          // Keep the original for the webview's lightbox and for link handling.
          token.attrSet('data-original-src', src)
        }
      }
    }

    if (token.children && token.children.length > 0) {
      rewriteImageSources(token.children, resolve)
    }
  }
}

/**
 * Rewrite `<img src="...">` inside raw HTML blocks/inline HTML. markdown-it
 * passes HTML through untouched, so those images would otherwise 404. This is
 * a narrow attribute-level rewrite on tokens already known to be HTML.
 */
export function rewriteHtmlImageSources(
  tokens: Token[],
  resolve: ResourceResolver,
): void {
  const rewrite = (html: string): string =>
    html.replace(
      /(<img\b[^>]*?\ssrc\s*=\s*)(["'])(.*?)\2/gi,
      (match, prefix: string, quote: string, src: string) => {
        if (!isLocalReference(src)) {
          return match
        }
        const resolved = resolve(src)
        return resolved === undefined
          ? match
          : `${prefix}${quote}${resolved}${quote}`
      },
    )

  for (const token of tokens) {
    if (token.type === 'html_block' || token.type === 'html_inline') {
      token.content = rewrite(token.content)
    }
    if (token.children && token.children.length > 0) {
      rewriteHtmlImageSources(token.children, resolve)
    }
  }
}

/**
 * markdown-it plugin applying both rewrites in a core rule. The resolver is
 * read from `env.resolveResource` so a single MarkdownIt instance can serve
 * documents in different directories.
 */
export interface ResourceEnv {
  resolveResource?: ResourceResolver
}

export default function ResourceUriPlugin(md: MarkdownIt): void {
  md.core.ruler.push('markdown_lens_resource_uri', state => {
    const env = state.env as ResourceEnv
    const resolve = env?.resolveResource
    if (!resolve) {
      return false
    }
    rewriteImageSources(state.tokens, resolve)
    rewriteHtmlImageSources(state.tokens, resolve)
    return true
  })
}
