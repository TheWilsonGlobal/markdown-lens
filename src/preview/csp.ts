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
 * Allowing `cspSource` instead is a sound trade: it is the webview's own
 * resource origin, and what can be served from it is already constrained to
 * `localResourceRoots` (extension media/ and dist/, plus the workspace folder).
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
 */
export function buildCsp(cspSource: string, nonce: string): string {
  return [
    `default-src 'none'`,
    // base-uri and form-action are navigation directives: they do NOT fall back
    // to default-src, so they must be listed explicitly. Without them a raw
    // <base href> or <form action> in an untrusted document (html: true passes
    // both through) can re-point every relative URL or post to an external
    // origin. See the regression tests in test/csp.test.ts.
    `base-uri 'none'`,
    `form-action 'none'`,
    `img-src ${cspSource} https: data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource} data:`,
    `script-src 'nonce-${nonce}' ${cspSource} 'wasm-unsafe-eval'`,
  ].join('; ')
}
