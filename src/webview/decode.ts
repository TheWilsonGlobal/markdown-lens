/**
 * Decoder for the base64 diagram sources the host embeds in placeholders.
 *
 * Ported from md-reader's `decodeGraphvizSource` (src/core/graphviz.ts) and the
 * exact inverse of the host's `encodeGraphvizSource` in src/render/graphviz.ts:
 *
 *   encode: encodeURIComponent -> collapse %XX escapes to bytes -> base64
 *   decode: base64 -> expand bytes to %XX escapes -> decodeURIComponent
 *
 * The host hand-rolls its base64 because it must run in Node without `Buffer`
 * assumptions; the webview is a browser, so it uses the native `atob` the
 * original source used. Both produce identical bytes.
 */

/** Decode a base64 diagram source back to UTF-8 text. */
export function decodeGraphvizSource(value: string): string {
  const utf8 = atob(value)
  const encoded = Array.from(
    utf8,
    char => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`,
  ).join('')
  return decodeURIComponent(encoded)
}
