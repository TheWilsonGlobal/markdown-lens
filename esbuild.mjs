import esbuild from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)

const production = process.argv.includes('--production')
const watch = process.argv.includes('--watch')

/** Shared options for both bundles. */
const shared = {
  bundle: true,
  minify: production,
  sourcemap: !production,
  sourcesContent: false,
  logLevel: 'info',
}

/** Extension host bundle: runs in VS Code's Node process. */
const extensionConfig = {
  ...shared,
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.js',
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  external: ['vscode'],
}

/**
 * Webview bundle: runs in the browser context of the webview.
 *
 * FORMAT: esm + splitting, not iife.
 *
 * mermaid and @viz-js/viz total ~4.8MB minified - measured, not estimated.
 * Bundling them into the entry would make every preview parse 4.8MB of
 * JavaScript even for documents with no diagrams. esbuild only honours
 * `import()` as a lazy boundary when it can emit a separate chunk, which
 * requires `format: 'esm'` + `splitting: true`; under `iife` a dynamic import
 * is inlined into the single output file and buys nothing.
 *
 * Consequences, both handled:
 *   - the shell loads the bundle with `<script type="module">` (see panel.ts)
 *   - chunks are fetched from dist/chunks/, covered by the existing dist/
 *     localResourceRoot. They carry no nonce of their own, and splitting also
 *     makes the entry begin with a *static* chunk import, which no nonce and no
 *     `'strict-dynamic'` grant can cover - so the shell's CSP allows the
 *     webview's own cspSource in `script-src`. See the CSP comment in panel.ts.
 *
 * `main.ts` imports `style.css`, so esbuild emits dist/webview.css alongside
 * dist/webview.js - both are referenced by the CSP'd shell HTML.
 */
const webviewConfig = {
  ...shared,
  entryPoints: ['src/webview/main.ts'],
  outdir: 'dist',
  entryNames: 'webview',
  chunkNames: 'chunks/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]',
  platform: 'browser',
  format: 'esm',
  splitting: true,
  target: 'es2020',
  loader: {
    '.svg': 'text',
    '.woff': 'file',
    '.woff2': 'file',
    '.ttf': 'file',
  },
}

/**
 * Vendor stylesheets copied verbatim into dist/.
 *
 * These are shipped rather than bundled because the shell links them directly:
 * the hljs pair must both be present so the theme switch is pure CSS (see
 * buildHtml in panel.ts), and katex.min.css references its fonts by relative
 * URL, which only resolves if the CSS and the fonts keep their relative layout.
 */
const VENDOR_STYLES = [
  ['katex/dist/katex.min.css', 'katex.min.css'],
  ['highlight.js/styles/github.css', 'hljs-github.css'],
  ['highlight.js/styles/github-dark.css', 'hljs-github-dark.css'],
]

/** Rewrite hljs rules so both themes can coexist in one document. */
export function scopeHljsTheme(css, selector) {
  // Both stylesheets style `.hljs` and `.hljs-*`. Prefixing every rule with a
  // [data-theme=...] attribute selector lets the browser pick the active one
  // from the root element the webview already sets, with no re-post on theme
  // change and no reliance on prefers-color-scheme (which would ignore an
  // explicit light/dark setting).
  //
  // Comments are stripped first: a rule following a `/* ... */` block has no
  // preceding `}` to anchor on, and leaving them in silently skipped the base
  // `.hljs` rule (background/foreground), leaking the light theme into dark.
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')

  // These files are flat rule lists - no @media/@supports nesting - so a
  // split on `}` is sufficient and is checked by assertScoped below.
  return withoutComments
    .split('}')
    .map(block => {
      const brace = block.indexOf('{')
      if (brace === -1) {
        return ''
      }
      const selectors = block.slice(0, brace).trim()
      // Collapse the body onto one line so the emitted file is exactly one
      // rule per line, which is what assertScoped relies on to parse it back.
      const body = block
        .slice(brace + 1)
        .trim()
        .replace(/\s*\n\s*/g, ' ')
      if (!selectors || !body) {
        return ''
      }
      const scoped = selectors
        .split(',')
        .map(one => one.trim())
        .filter(Boolean)
        .map(one => `${selector} ${one}`)
        .join(',')
      return `${scoped}{${body}}`
    })
    .filter(Boolean)
    .join('\n')
}

/**
 * Fail the build if any rule escaped scoping. An unscoped `.hljs` rule applies
 * in both themes and is exactly the bug this transform exists to prevent.
 */
export function assertScoped(css, selector, outName) {
  for (const rule of css.split('\n')) {
    const head = rule.slice(0, rule.indexOf('{'))
    for (const one of head.split(',')) {
      if (one.trim() && !one.trim().startsWith(selector)) {
        throw new Error(
          `${outName}: rule "${one.trim()}" is not scoped to ${selector}`,
        )
      }
    }
  }
}

function copyVendorAssets() {
  fs.mkdirSync('dist', { recursive: true })

  for (const [specifier, outName] of VENDOR_STYLES) {
    const source = require.resolve(specifier)
    let css = fs.readFileSync(source, 'utf8')

    if (outName === 'hljs-github.css') {
      css = scopeHljsTheme(css, ':root[data-theme="light"]')
      assertScoped(css, ':root[data-theme="light"]', outName)
    } else if (outName === 'hljs-github-dark.css') {
      css = scopeHljsTheme(css, ':root[data-theme="dark"]')
      assertScoped(css, ':root[data-theme="dark"]', outName)
    }

    fs.writeFileSync(path.join('dist', outName), css)
  }

  // katex.min.css asks for fonts/KaTeX_*.woff2 relative to itself.
  const katexFonts = path.join(
    path.dirname(require.resolve('katex/dist/katex.min.css')),
    'fonts',
  )
  const outFonts = path.join('dist', 'fonts')
  fs.mkdirSync(outFonts, { recursive: true })
  for (const file of fs.readdirSync(katexFonts)) {
    // woff2 covers every browser the webview runs in; skipping woff/ttf keeps
    // the packaged extension ~1.5MB smaller.
    if (!file.endsWith('.woff2')) continue
    fs.copyFileSync(path.join(katexFonts, file), path.join(outFonts, file))
  }
}

async function main() {
  copyVendorAssets()

  const contexts = await Promise.all([
    esbuild.context(extensionConfig),
    esbuild.context(webviewConfig),
  ])

  if (watch) {
    await Promise.all(contexts.map(context => context.watch()))
    return
  }

  await Promise.all(contexts.map(context => context.rebuild()))
  await Promise.all(contexts.map(context => context.dispose()))
}

// Only build when run as a script; test/ imports the helpers above.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(error => {
    console.error(error)
    process.exit(1)
  })
}
