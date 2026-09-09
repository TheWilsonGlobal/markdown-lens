/**
 * Pure link-safety policy for the `openLink` message.
 *
 * Deliberately free of `vscode` and `node:fs` imports so the security-critical
 * decisions can be unit-tested directly rather than through a mocked host API.
 * `panel.ts` performs the effects; this module decides what is allowed.
 */
import * as path from 'path'

/**
 * What the host should do with an href posted by the webview.
 *
 * - `anchor`   - in-page fragment, already handled inside the webview.
 * - `external` - a scheme on the allow-list, safe to hand to `openExternal`.
 * - `relative` - document-relative path, still subject to a containment check.
 * - `blocked`  - carries a scheme that is not on the allow-list. Dropped.
 */
export type LinkKind = 'anchor' | 'external' | 'relative' | 'blocked'

/**
 * Schemes we are willing to hand to `vscode.env.openExternal`.
 *
 * This is an allow-list, not a deny-list, and that direction matters. The
 * webview posts the href verbatim, and `html: true` lets a raw
 * `<a href="javascript:...">` in a `.md` file survive markdown-it untouched, so
 * anything reaching this function is attacker-controlled. `openExternal` feeds
 * VS Code's URI handler, which is inside the host process: `javascript:`,
 * `command:workbench.action.terminal.new`, `data:text/html;base64,...` and
 * `file:` all become host-side execution or disclosure primitives there, not
 * the page-confined nuisance the same href would be in a browser. Enumerating
 * bad schemes cannot work - the set is open-ended - so we enumerate good ones.
 */
const ALLOWED_SCHEMES = new Set(['http', 'https', 'mailto'])

/**
 * Matches a URI scheme per RFC 3986: ALPHA *( ALPHA / DIGIT / "+" / "-" / "." ).
 *
 * Anchored, so a bare relative path such as `docs/a:b.md` is not mistaken for a
 * scheme - a colon later in the string does not make a scheme.
 */
const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i

/**
 * Classify an href posted by the webview. Never throws.
 *
 * Leading whitespace and embedded control characters are stripped before the
 * scheme test: browsers ignore both when resolving a URL, so `java\nscript:` and
 * ` javascript:` are live vectors that a naive regex on the raw string misses.
 */
export function classifyLink(href: string): LinkKind {
  const cleaned = stripForSchemeTest(href)

  if (!cleaned) {
    return 'blocked'
  }

  if (cleaned.startsWith('#')) {
    return 'anchor'
  }

  const match = SCHEME_RE.exec(cleaned)
  if (!match) {
    // Protocol-relative `//host/path` has no scheme but is not document-relative
    // either; resolving it as a path would produce a nonsense UNC target.
    if (cleaned.startsWith('//')) {
      return 'blocked'
    }
    return 'relative'
  }

  return ALLOWED_SCHEMES.has(match[1].toLowerCase()) ? 'external' : 'blocked'
}

/**
 * Remove the characters a URL parser ignores, so they cannot be used to hide a
 * scheme from `SCHEME_RE`. Tab, newline and carriage return are stripped
 * anywhere in the string (per the WHATWG URL parser); other C0 controls and
 * spaces are only trimmed from the ends.
 */
function stripForSchemeTest(href: string): string {
  // The leading-control trim is written as a loop rather than a regex
  // character range: matching C0 controls is the intent here, but
  // `no-control-regex` flags that range because it is usually a mistake, and a
  // blanket disable would suppress the rule for genuine mistakes later.
  const withoutInline = href.replace(/[\t\n\r]/g, '')

  let start = 0
  while (
    start < withoutInline.length &&
    withoutInline.charCodeAt(start) <= 0x20
  ) {
    start++
  }
  return withoutInline.slice(start)
}

/**
 * Split a relative href into its path and its `#fragment`/`?query` suffix, and
 * percent-decode the path.
 *
 * ORDERING IS THE POINT: decoding happens here, before any containment check
 * runs, because `..%2F..%2Fsecret.txt` contains no separator until it is
 * decoded. A check performed on the raw string would see a single harmless
 * path segment and pass, and the decode that turned `%2F` into a separator
 * would then happen downstream, after the guard had already approved it.
 *
 * Returns `undefined` when the href cannot be decoded (malformed percent
 * escapes) or has no path component.
 */
export function parseRelativeTarget(
  href: string,
): { filePath: string; suffix: string } | undefined {
  const match = /^([^?#]*)([?#].*)?$/.exec(href)
  if (!match) {
    return undefined
  }

  let filePath: string
  try {
    filePath = decodeURIComponent(match[1])
  } catch {
    // Malformed escape such as `%zz`. Refuse rather than guess.
    return undefined
  }

  if (!filePath) {
    return undefined
  }

  return { filePath, suffix: match[2] ?? '' }
}

/**
 * Normalize a filesystem path for prefix comparison.
 *
 * Windows paths are case-insensitive, so comparing raw would reject valid
 * paths that differ only in case.
 *
 * The `path` implementation is selected from `platform` rather than using the
 * ambient `path`, whose behaviour follows the host: `path.normalize` on Windows
 * rewrites `/` to `\` no matter which platform was requested, so a
 * posix-flavoured comparison would silently be done with win32 semantics.
 */
export function normalizeForCompare(
  fsPath: string,
  platform: string = process.platform,
): string {
  const impl = platform === 'win32' ? path.win32 : path.posix
  const normalized = impl.normalize(fsPath)
  return platform === 'win32' ? normalized.toLowerCase() : normalized
}

/**
 * True when `targetPath` is one of `rootPaths` or sits underneath one.
 *
 * The `path.sep` in the prefix test is load-bearing: a bare `startsWith`
 * would accept `/foobar` as being inside `/foo`, which is a different
 * directory that merely shares a textual prefix.
 *
 * Callers must pass an already-resolved absolute path - this function does no
 * resolution of its own, and handing it a relative path would compare
 * meaningless strings.
 */
export function isPathWithinRoots(
  targetPath: string,
  rootPaths: readonly string[],
  platform: string = process.platform,
): boolean {
  const target = normalizeForCompare(targetPath, platform)
  const sep = platform === 'win32' ? '\\' : '/'

  return rootPaths.some(root => {
    const normalizedRoot = normalizeForCompare(root, platform)
    if (target === normalizedRoot) {
      return true
    }
    // A root may already end in a separator (a drive root such as `C:\`);
    // appending a second one would never match.
    const prefix = normalizedRoot.endsWith(sep)
      ? normalizedRoot
      : `${normalizedRoot}${sep}`
    return target.startsWith(prefix)
  })
}
