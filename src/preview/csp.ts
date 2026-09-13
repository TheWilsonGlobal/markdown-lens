/**
 * The webview's Content-Security-Policy.
 *
 * Deliberately free of `vscode` imports, for the same reason as link-policy.ts:
 * the CSP is a security boundary, and keeping it pure lets it be asserted
 * directly in unit tests instead of through a live `vscode.Webview`.
 */

/**
 * Build the webview's Content-Security-Policy header value.
 *
 * `unsafe-inline` for styles only: KaTeX and Mermaid both write inline style
 * attributes on the nodes they generate, and mermaid injects a <style> element
 * per diagram. Scripts stay nonce-locked. See README "Security".
 *
 * `script-src` lists the nonce AND `cspSource`, and deliberately does NOT use
 * `'strict-dynamic'`.
 *
 * The bundle is built with esbuild `splitting: true`, so dist/webview.js begins
 * with a *static* import of a shared chunk (`import"./chunks/chunk-XXXX.js"`)
 * in addition to the `import()` calls that lazy-load mermaid/@viz-js/viz.
 * `'strict-dynamic'` only propagates trust through scripts a trusted script
 * inserts programmatically; a static import specifier carries no nonce and gets
 * no such grant. Worse, `'strict-dynamic'` makes the browser *ignore*
 * host-source expressions, so adding cspSource alongside it would not help
 * either - the entry module would fail on its first line and the preview would
 * render blank, not merely lose its diagrams.
 *
 * Allowing a host-source instead is a sound trade, but it must be the narrowest
 * one that still covers the chunks - and `cspSource` is NOT that. `cspSource` is
 * an ORIGIN with no path component ("the origin that should be used in a content
 * security policy rule", per the vscode API docs), so it matches EVERY path the
 * webview can serve. Since `localResourceRoots` includes the whole workspace
 * folder, naming it in `script-src` would make any .js file sitting beside the
 * document - in a repo the user merely cloned and opened - a permitted script
 * source. That is the opposite of what this comment used to claim.
 *
 * `scriptBase` is therefore the webview URI of the extension's own dist/
 * directory, which is where the entry module and its chunks actually live. A
 * CSP host-source with a path ending in `/` is a prefix match, so this covers
 * dist/webview.js and dist/chunks/* while excluding the workspace entirely.
 *
 * No `unsafe-inline` accompanies it in `script-src`, so inline script injected
 * into rendered markdown still cannot execute - the nonce remains the gate for
 * inline script.
 *
 * `'wasm-unsafe-eval'` is required by Graphviz. `@viz-js/viz` is an
 * Emscripten/WebAssembly build, and `WebAssembly.instantiate()` is barred by
 * default under a `script-src` that does not name a source for it; a nonce and
 * a host-source do not grant it, because the module bytes are compiled rather
 * than fetched as a script. Without this token every ```graphviz block fails at
 * runtime with a CompileError and renders no SVG. `'wasm-unsafe-eval'` is
 * strictly narrower than `'unsafe-eval'`: it permits WebAssembly compilation
 * and instantiation ONLY, and does not enable `eval`, `new Function` or any
 * other string-to-JavaScript execution. Bare `'unsafe-eval'` is NOT present and
 * must not be added - see the regression test in test/csp.test.ts.
 *
 * `font-src` must list cspSource: katex.min.css loads KaTeX_*.woff2 from
 * dist/fonts/, and without this math falls back to system glyphs.
 *
 * `img-src` deliberately does NOT include bare `https:`. Combined with the
 * `style-src 'unsafe-inline'` above, a remote image source is an exfiltration
 * channel that fires on render with no user interaction: an attribute-selector
 * rule in an injected <style> can encode document content into a background
 * image URL and ship it to an arbitrary origin. Since `unsafe-inline` is forced
 * by KaTeX and Mermaid and cannot be dropped, `img-src` is the lever that closes
 * the channel.
 *
 * The cost is real and intentional: remote images (`![](https://...)`) no longer
 * load, and show as broken. Local images, `data:` URIs and every diagram still
 * render, because those go through cspSource. If remote images are wanted back,
 * that is a deliberate product decision to reopen this channel - not a bug to be
 * quietly patched by re-adding the token.
 */
export function buildCsp(
  cspSource: string,
  nonce: string,
  scriptBase: string,
): string {
  // A path-bearing host-source is a PREFIX match, so the trailing slash is
  // load-bearing: without it, `.../dist` would also authorise a sibling
  // `.../dist-evil.js`.
  const scriptSource = scriptBase.endsWith('/') ? scriptBase : `${scriptBase}/`

  return [
    `default-src 'none'`,
    // base-uri and form-action are navigation directives: they do NOT fall back
    // to default-src, so they must be listed explicitly. Without them a raw
    // <base href> or <form action> in an untrusted document (html: true passes
    // both through) can re-point every relative URL or post to an external
    // origin. See the regression tests in test/csp.test.ts.
    `base-uri 'none'`,
    `form-action 'none'`,
    // Neither falls back to default-src in every engine, and both are cheap
    // insurance against a raw <iframe>/<object> in an untrusted document:
    // html: true passes those through verbatim.
    `frame-src 'none'`,
    `object-src 'none'`,
    `img-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource} data:`,
    `script-src 'nonce-${nonce}' ${scriptSource} 'wasm-unsafe-eval'`,
  ].join('; ')
}
