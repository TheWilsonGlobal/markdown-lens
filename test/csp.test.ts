/**
 * The webview's Content-Security-Policy.
 *
 * This file exists because of a defect found in a real Extension Development
 * Host: `@viz-js/viz` is an Emscripten/WebAssembly build, and every Graphviz
 * diagram failed to render with
 *
 *   CompileError: WebAssembly.instantiate(): ... violates the following
 *   Content Security Policy directive ... "script-src 'nonce-...' 'self' ..."
 *
 * A nonce plus a host-source does not authorise WebAssembly compilation; only
 * `'wasm-unsafe-eval'` does. Mermaid is pure JS and rendered fine throughout,
 * which is why the markdown-it-level graphviz tests never caught this - they
 * exercise the block plugin and never instantiate the WASM module.
 *
 * The second assertion is the load-bearing half. `'wasm-unsafe-eval'` is
 * strictly narrower than `'unsafe-eval'`: it permits WebAssembly compilation
 * only, and does NOT enable `eval` or `new Function`. A future edit that
 * "simplifies" the token to bare `'unsafe-eval'` would silently widen the
 * policy to arbitrary string-to-JS execution while still making diagrams work,
 * so nothing else in the suite would notice.
 */
import { describe, it, expect } from 'vitest'
import { buildCsp } from '../src/preview/csp'

const CSP_SOURCE = 'https://file+.vscode-resource.vscode-cdn.net'
const NONCE = 'dGVzdC1ub25jZS12YWx1ZQ=='
/** What asset('dist') resolves to in a real webview: origin PLUS a path. */
const SCRIPT_BASE = `${CSP_SOURCE}/c%3A/ext/markdown-lens/dist`

/** Pull one directive out of a `a; b; c` policy string. */
function directive(csp: string, name: string): string {
  const found = csp
    .split(';')
    .map(part => part.trim())
    .find(part => part === name || part.startsWith(`${name} `))
  if (!found) {
    throw new Error(`no ${name} directive in: ${csp}`)
  }
  return found
}

describe('buildCsp', () => {
  const csp = buildCsp(CSP_SOURCE, NONCE, SCRIPT_BASE)

  it("grants 'wasm-unsafe-eval' so @viz-js/viz can instantiate its WASM", () => {
    expect(directive(csp, 'script-src')).toContain(`'wasm-unsafe-eval'`)
  })

  it("does NOT grant bare 'unsafe-eval'", () => {
    // Matches `'unsafe-eval'` only when not preceded by `wasm-`, so the
    // narrower token above cannot satisfy this check by accident.
    expect(csp).not.toMatch(/(?<!wasm-)'unsafe-eval'/)
  })

  it("keeps 'wasm-unsafe-eval' in script-src and nowhere else", () => {
    const elsewhere = csp
      .split(';')
      .map(part => part.trim())
      .filter(part => !part.startsWith('script-src'))
    for (const part of elsewhere) {
      expect(part).not.toContain('wasm-unsafe-eval')
    }
  })

  it('still nonce-locks script-src', () => {
    expect(directive(csp, 'script-src')).toContain(`'nonce-${NONCE}'`)
  })

  it('does not allow inline script', () => {
    expect(directive(csp, 'script-src')).not.toContain(`'unsafe-inline'`)
  })

  it("keeps default-src 'none'", () => {
    expect(directive(csp, 'default-src')).toBe(`default-src 'none'`)
  })

  it("confines 'unsafe-inline' to style-src", () => {
    // KaTeX and Mermaid write inline style attributes; that relaxation is
    // documented, but it must not spread to any other directive.
    const withInline = csp
      .split(';')
      .map(part => part.trim())
      .filter(part => part.includes(`'unsafe-inline'`))
    expect(withInline).toHaveLength(1)
    expect(withInline[0]?.startsWith('style-src')).toBe(true)
  })

  it('interpolates the caller cspSource into the resource directives', () => {
    for (const name of ['img-src', 'style-src', 'font-src']) {
      expect(directive(csp, name)).toContain(CSP_SOURCE)
    }
  })

  /*
   * script-src is the one directive that must NOT take the bare cspSource.
   * cspSource is an origin with no path, and localResourceRoots includes the
   * whole workspace folder - so naming it here would make any .js file beside
   * the document, in a repo the user merely cloned, a permitted script source.
   */
  it('scopes script-src to the extension dist/, not the whole origin', () => {
    const scriptSrc = directive(csp, 'script-src')
    expect(scriptSrc).toContain(`${SCRIPT_BASE}/`)
    // The bare origin must not appear as a source of its own. Stripping the
    // scoped source first is what makes this check meaningful - the scoped
    // source naturally starts with the origin.
    const withoutScoped = scriptSrc.split(`${SCRIPT_BASE}/`).join('')
    expect(withoutScoped).not.toContain(CSP_SOURCE)
  })

  it('ends the script-src host-source with a slash so it cannot prefix-match a sibling', () => {
    // Without the trailing slash, `.../dist` would also authorise a
    // sibling `.../dist-evil.js` - CSP path matching is a prefix match.
    expect(directive(csp, 'script-src')).toContain(`${SCRIPT_BASE}/`)
    expect(buildCsp(CSP_SOURCE, NONCE, `${SCRIPT_BASE}/`)).toBe(csp)
  })

  it('does not let the workspace serve scripts', () => {
    const workspaceScript = `${CSP_SOURCE}/c%3A/work/repo/evil.js`
    expect(directive(csp, 'script-src')).not.toContain(workspaceScript)
  })

  /*
   * img-src + style-src 'unsafe-inline' is an exfiltration pair: an injected
   * <style> using attribute selectors can encode document content into a
   * background-image URL and ship it to a remote origin on render, with no
   * interaction. 'unsafe-inline' is forced by KaTeX/Mermaid, so img-src is the
   * lever. Re-adding `https:` reopens the channel.
   */
  it('does not allow remote images, which would be an exfiltration channel', () => {
    const imgSrc = directive(csp, 'img-src')
    expect(imgSrc).not.toMatch(/\bhttps:(?!\/)/)
    expect(imgSrc).not.toContain('http:')
    expect(imgSrc).not.toContain('*')
  })

  it('still allows local and data: images', () => {
    const imgSrc = directive(csp, 'img-src')
    expect(imgSrc).toContain(CSP_SOURCE)
    expect(imgSrc).toContain('data:')
  })

  it("locks frame-src and object-src to 'none'", () => {
    // html: true passes a raw <iframe>/<object> through verbatim, and these
    // directives do not reliably inherit from default-src.
    expect(directive(csp, 'frame-src')).toBe("frame-src 'none'")
    expect(directive(csp, 'object-src')).toBe("object-src 'none'")
  })

  // base-uri and form-action are navigation directives and do NOT fall back to
  // default-src the way fetch directives do. Since markdown-it runs with
  // html: true, a <base href> or <form action> in an untrusted document reaches
  // the webview verbatim - so these two must be stated explicitly or the
  // default-src 'none' above provides no protection against either.
  it("locks base-uri to 'none' so a raw <base href> cannot repoint relative URLs", () => {
    expect(directive(csp, 'base-uri')).toBe("base-uri 'none'")
  })

  it("locks form-action to 'none' so a raw <form> cannot post to another origin", () => {
    expect(directive(csp, 'form-action')).toBe("form-action 'none'")
  })
})
