/**
 * Graphviz/DOT detection and placeholder encoding, ported from
 * md-reader's src/core/graphviz.ts.
 *
 * Rendering happens client-side in the webview; the host only emits an encoded
 * placeholder. Must stay free of `vscode` and DOM dependencies.
 */

const GRAPHVIZ_INFO_TOKENS = new Set(['digraph', 'dot', 'graphviz'])
const GRAPHVIZ_SOURCE_PREFIX =
  /^(?:strict\s+)?(?:(?:di)?graph\b(?:\s+["\w.-]+)?\s*\{|(?:di)?graph\s*\{)/i

export const GRAPHVIZ_CLASS = 'markdown-lens__graphviz'
export const GRAPHVIZ_CONTENT_CLASS = `${GRAPHVIZ_CLASS}-content`
export const GRAPHVIZ_ERROR_CLASS = `${GRAPHVIZ_CLASS}-error`
export const GRAPHVIZ_SOURCE_ATTR = 'data-graphviz-source'
export const GRAPHVIZ_STATUS_ATTR = 'data-graphviz-status'

export const MERMAID_CLASS = 'markdown-lens__mermaid'
export const MERMAID_SOURCE_ATTR = 'data-mermaid-source'
export const MERMAID_STATUS_ATTR = 'data-mermaid-status'

/**
 * True when a fence should be rendered by Graphviz rather than as a plain code
 * block. An explicit `dot`/`digraph`/`graphviz` info string always wins; a
 * `mermaid` fence is claimed only when its body actually starts with DOT
 * syntax. This override is why graphviz-block installs after the other plugins.
 */
export function isGraphvizCodeBlock(info = '', code = ''): boolean {
  const token = info.trim().toLowerCase()
  if (GRAPHVIZ_INFO_TOKENS.has(token)) {
    return true
  }
  if (token === 'mermaid') {
    return GRAPHVIZ_SOURCE_PREFIX.test(code.trimStart())
  }
  return false
}

/** True when a fence is a mermaid fence that is *not* DOT source. */
export function isMermaidCodeBlock(info = '', code = ''): boolean {
  return (
    info.trim().toLowerCase() === 'mermaid' && !isGraphvizCodeBlock(info, code)
  )
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/**
 * `btoa` over a latin1 string. Implemented by hand because the extension host
 * is Node and the webview is a browser; this keeps the encoding identical on
 * both sides without depending on `Buffer` or a DOM global.
 */
function encodeBase64(latin1: string): string {
  let output = ''
  for (let i = 0; i < latin1.length; i += 3) {
    const a = latin1.charCodeAt(i)
    const b = latin1.charCodeAt(i + 1)
    const c = latin1.charCodeAt(i + 2)
    const hasB = i + 1 < latin1.length
    const hasC = i + 2 < latin1.length

    output += BASE64_ALPHABET[a >> 2]
    output += BASE64_ALPHABET[((a & 0x03) << 4) | (hasB ? b >> 4 : 0)]
    output += hasB
      ? BASE64_ALPHABET[((b & 0x0f) << 2) | (hasC ? c >> 6 : 0)]
      : '='
    output += hasC ? BASE64_ALPHABET[c & 0x3f] : '='
  }
  return output
}

/** `atob` producing a latin1 string. */
function decodeBase64(base64: string): string {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '')
  let output = ''
  for (let i = 0; i < clean.length; i += 4) {
    const chunk = [0, 1, 2, 3].map(offset => {
      const index = BASE64_ALPHABET.indexOf(clean[i + offset] ?? 'A')
      return index < 0 ? 0 : index
    })
    const bytes = [
      (chunk[0] << 2) | (chunk[1] >> 4),
      ((chunk[1] & 0x0f) << 4) | (chunk[2] >> 2),
      ((chunk[2] & 0x03) << 6) | chunk[3],
    ]
    const available = Math.min(3, clean.length - i - 1)
    for (let byte = 0; byte < available; byte++) {
      output += String.fromCharCode(bytes[byte])
    }
  }
  return output
}

/** UTF-8 safe base64 encode, matching the source's encodeURIComponent trick. */
export function encodeGraphvizSource(code: string): string {
  const utf8 = encodeURIComponent(code).replace(
    /%([0-9A-F]{2})/g,
    (_, hex: string) => String.fromCharCode(parseInt(hex, 16)),
  )
  return encodeBase64(utf8)
}

/** Inverse of {@link encodeGraphvizSource}. */
export function decodeGraphvizSource(value: string): string {
  const utf8 = decodeBase64(value)
  const encoded = Array.from(
    utf8,
    char => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`,
  ).join('')
  return decodeURIComponent(encoded)
}

function escapeHtml(content: string): string {
  return String(content)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** The `pre.markdown-lens__graphviz[data-graphviz-source]` contract element. */
export function renderGraphvizPlaceholder(code: string): string {
  const source = encodeGraphvizSource(code)
  return `<pre class="${GRAPHVIZ_CLASS}" ${GRAPHVIZ_SOURCE_ATTR}="${source}" ${GRAPHVIZ_STATUS_ATTR}="pending"><code class="${GRAPHVIZ_CONTENT_CLASS}">${escapeHtml(
    code,
  )}</code></pre>`
}

/**
 * Mermaid placeholder. The source extension rendered mermaid inline via
 * `@md-reader/markdown-it-mermaid`; here the webview owns rendering, so the
 * host emits the raw source both as text content (what mermaid's own
 * initialiser reads) and as an encoded attribute (stable across re-renders).
 */
export function renderMermaidPlaceholder(code: string): string {
  const source = encodeGraphvizSource(code)
  return `<pre class="mermaid ${MERMAID_CLASS}" ${MERMAID_SOURCE_ATTR}="${source}" ${MERMAID_STATUS_ATTR}="pending">${escapeHtml(
    code,
  )}</pre>`
}
