/**
 * Security tests for the link-safety policy.
 *
 * Both of the bugs these cover were exploitable from a plain `.md` file:
 * `html: true` lets a raw <a href> through markdown-it verbatim and the webview
 * posts the href unresolved, so everything asserted here is reachable by an
 * untrusted document.
 */
import { describe, it, expect } from 'vitest'
import * as path from 'path'
import {
  classifyLink,
  isPathWithinRoots,
  normalizeForCompare,
  parseRelativeTarget,
} from '../src/preview/link-policy'

describe('classifyLink - dangerous schemes are blocked', () => {
  // Each of these previously fell through the catch-all
  // `/^[a-z][a-z0-9+.-]*:/i` branch straight into `env.openExternal`, which
  // feeds VS Code URI handling inside the host process.
  it.each([
    ['javascript:alert(1)', 'script execution via the host URI handler'],
    ['JavaScript:alert(1)', 'scheme matching must be case-insensitive'],
    ['command:workbench.action.terminal.new', 'arbitrary command execution'],
    ['data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==', 'data URI'],
    ['vbscript:msgbox(1)', 'legacy script scheme'],
    ['file:///C:/Windows/System32/drivers/etc/hosts', 'local file disclosure'],
    ['vscode:extension/evil.evil', 'internal vscode scheme'],
    ['ms-settings:windowsupdate', 'OS handler scheme'],
  ])('blocks %s (%s)', href => {
    expect(classifyLink(href)).toBe('blocked')
  })

  it('blocks a scheme hidden behind leading whitespace', () => {
    // A URL parser strips these before resolving, so an anchored regex on the
    // raw string would see no scheme and treat it as a relative path.
    expect(classifyLink('  javascript:alert(1)')).toBe('blocked')
  })

  it('blocks a scheme split by an embedded newline or tab', () => {
    expect(classifyLink('java\nscript:alert(1)')).toBe('blocked')
    expect(classifyLink('java\tscript:alert(1)')).toBe('blocked')
    expect(classifyLink('java\r\nscript:alert(1)')).toBe('blocked')
  })

  it('blocks protocol-relative URLs', () => {
    expect(classifyLink('//evil.example.com/x')).toBe('blocked')
  })

  it('blocks the empty href', () => {
    expect(classifyLink('')).toBe('blocked')
  })
})

describe('classifyLink - allowed schemes', () => {
  it.each([
    'http://example.com',
    'https://example.com/a?b=1#c',
    'HTTPS://EXAMPLE.COM',
    'mailto:someone@example.com',
  ])('treats %s as external', href => {
    expect(classifyLink(href)).toBe('external')
  })
})

describe('classifyLink - anchors and relative paths', () => {
  it('treats a fragment as an anchor', () => {
    expect(classifyLink('#section-1')).toBe('anchor')
  })

  it.each([
    './rel.md',
    'rel.md',
    '../sibling/notes.md',
    'docs/image.png',
    'file with spaces.md',
  ])('treats %s as relative', href => {
    expect(classifyLink(href)).toBe('relative')
  })

  it('does not mistake a later colon for a scheme', () => {
    // `docs/a:b.md` has a colon but no scheme - a non-anchored regex would
    // misread it and hand a bare path to openExternal.
    expect(classifyLink('docs/a:b.md')).toBe('relative')
  })

  it('classifies a traversal as relative, leaving containment to the guard', () => {
    // classifyLink deliberately does not judge traversal; that is the
    // containment guard's job, and this pins the division of labour.
    expect(classifyLink('../../../../etc/passwd')).toBe('relative')
  })
})

describe('parseRelativeTarget - decoding happens before inspection', () => {
  it('decodes %2F into a real separator', () => {
    // The whole point: the containment check must run on the decoded path.
    // Decoding after a textual check is what let `..%2F..%2Fsecret.txt`
    // through.
    const parsed = parseRelativeTarget('..%2F..%2Fsecret.txt')
    expect(parsed?.filePath).toBe('../../secret.txt')
  })

  it('splits the fragment off the path', () => {
    const parsed = parseRelativeTarget('notes.md#heading')
    expect(parsed).toEqual({ filePath: 'notes.md', suffix: '#heading' })
  })

  it('splits the query off the path', () => {
    const parsed = parseRelativeTarget('image.png?v=2')
    expect(parsed).toEqual({ filePath: 'image.png', suffix: '?v=2' })
  })

  it('decodes percent-encoded spaces', () => {
    expect(parseRelativeTarget('my%20file.md')?.filePath).toBe('my file.md')
  })

  it('refuses a malformed escape rather than guessing', () => {
    expect(parseRelativeTarget('%zz')).toBeUndefined()
  })

  it('returns undefined for an empty path component', () => {
    expect(parseRelativeTarget('#only-fragment')).toBeUndefined()
  })
})

describe('isPathWithinRoots - posix', () => {
  const roots = ['/proj', '/ext/dist']
  const within = (target: string): boolean =>
    isPathWithinRoots(target, roots, 'linux')

  it('accepts a path inside a root', () => {
    expect(within('/proj/docs/readme.md')).toBe(true)
  })

  it('accepts the root itself', () => {
    expect(within('/proj')).toBe(true)
  })

  it('rejects a sibling sharing a textual prefix', () => {
    // `/proj` vs `/project`: a bare startsWith without the separator accepts
    // this, and it is a different directory.
    expect(within('/project/secret.txt')).toBe(false)
    expect(within('/proj-backup/secret.txt')).toBe(false)
  })

  it('rejects an absolute path outside every root', () => {
    expect(within('/etc/passwd')).toBe(false)
  })

  it('rejects a traversal that climbs out and back to a prefix sibling', () => {
    expect(within('/proj/../project/secret.txt')).toBe(false)
  })

  it('accepts a traversal that stays inside after normalization', () => {
    expect(within('/proj/docs/../readme.md')).toBe(true)
  })

  it('is case-sensitive off win32', () => {
    expect(within('/PROJ/readme.md')).toBe(false)
  })
})

describe('isPathWithinRoots - win32', () => {
  const roots = ['C:\\proj', 'C:\\ext\\dist']
  const within = (target: string): boolean =>
    isPathWithinRoots(target, roots, 'win32')

  it('accepts a path inside a root', () => {
    expect(within('C:\\proj\\docs\\readme.md')).toBe(true)
  })

  it('is case-insensitive on win32', () => {
    expect(within('c:\\PROJ\\Docs\\Readme.md')).toBe(true)
  })

  it('rejects a sibling sharing a textual prefix', () => {
    expect(within('C:\\project\\secret.txt')).toBe(false)
  })

  it('rejects the documented traversal targets', () => {
    // Exactly the paths the reviewer reached from a doc at C:/proj/docs.
    expect(within('C:\\Windows\\System32\\drivers\\etc\\hosts')).toBe(false)
    expect(within('C:\\secret.txt')).toBe(false)
    expect(within('C:\\etc\\passwd')).toBe(false)
  })

  it('accepts a drive root as a root, without a doubled separator', () => {
    expect(isPathWithinRoots('C:\\anything.txt', ['C:\\'], 'win32')).toBe(true)
  })
})

describe('end-to-end traversal: decode, resolve, then check', () => {
  // Mirrors exactly what PreviewSession.openRelativeLink does, with the same
  // ordering, for a document at C:/proj/docs/readme.md.
  const documentDir = path.win32.join('C:\\', 'proj', 'docs')
  const roots = ['C:\\proj']

  const wouldOpen = (href: string): boolean => {
    const parsed = parseRelativeTarget(href)
    if (!parsed) {
      return false
    }
    const absolute = path.win32.resolve(documentDir, parsed.filePath)
    return isPathWithinRoots(absolute, roots, 'win32')
  }

  it('blocks ../../../../Windows/System32/drivers/etc/hosts', () => {
    expect(wouldOpen('../../../../Windows/System32/drivers/etc/hosts')).toBe(
      false,
    )
  })

  it('blocks the %2F-encoded traversal', () => {
    // Fails if the decode is moved after the check.
    expect(wouldOpen('..%2F..%2Fsecret.txt')).toBe(false)
  })

  it('blocks /etc/passwd, which resolves to the drive root', () => {
    expect(wouldOpen('/etc/passwd')).toBe(false)
  })

  it('blocks an out-of-workspace .md, not just non-markdown files', () => {
    // The .md branch spawned a preview of whatever it was given, so it needs
    // the same guard as the vscode.open branch.
    expect(wouldOpen('../../../secrets.md')).toBe(false)
  })

  it('still allows a legitimate sibling document', () => {
    expect(wouldOpen('./other.md')).toBe(true)
    expect(wouldOpen('../README.md')).toBe(true)
    expect(wouldOpen('my%20notes.md')).toBe(true)
  })
})

describe('normalizeForCompare', () => {
  it('lowercases on win32', () => {
    expect(normalizeForCompare('C:\\Proj\\A.md', 'win32')).toBe(
      'c:\\proj\\a.md',
    )
  })

  it('preserves case elsewhere', () => {
    expect(normalizeForCompare('/Proj/A.md', 'linux')).toBe('/Proj/A.md')
  })
})
