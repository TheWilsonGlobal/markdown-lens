/**
 * The hljs theme switch is pure CSS: both stylesheets ship, each scoped at
 * build time to a `data-theme` value, and the browser picks one. That scoping
 * is a text transform over vendor CSS, so it is worth testing directly - an
 * unscoped rule silently applies in BOTH themes, which is invisible until
 * someone looks at a dark preview and sees a white code block.
 */
import { describe, it, expect } from 'vitest'
// @ts-expect-error - esbuild.mjs is plain JS with no type declarations.
import { scopeHljsTheme, assertScoped } from '../esbuild.mjs'

const LIGHT = ':root[data-theme="light"]'

const scope = scopeHljsTheme as (css: string, selector: string) => string
const assert = assertScoped as (
  css: string,
  selector: string,
  name: string,
) => void

describe('scopeHljsTheme', () => {
  it('prefixes a simple rule', () => {
    expect(scope('.hljs { color: red }', LIGHT)).toBe(
      `${LIGHT} .hljs{color: red}`,
    )
  })

  it('prefixes every selector in a comma-separated list', () => {
    const out = scope('.a, .b { color: red }', LIGHT)
    expect(out).toBe(`${LIGHT} .a,${LIGHT} .b{color: red}`)
  })

  it('scopes a rule that follows a comment block', () => {
    // Regression: the original implementation anchored on `}`, so the first
    // rule after a /* ... */ header was emitted unscoped and leaked across
    // themes. This is the exact rule that carries the code background.
    const css = '/*!\n  Theme: GitHub\n*/\n.hljs {\n  background: #fff\n}'
    const out = scope(css, LIGHT)
    expect(out).toBe(`${LIGHT} .hljs{background: #fff}`)
    expect(out).not.toMatch(/^\.hljs/m)
  })

  it('drops comments entirely', () => {
    expect(scope('/* note */ .a { color: red }', LIGHT)).not.toContain('note')
  })

  it('emits exactly one rule per line', () => {
    const css = '.a { color: red;\n  background: blue }\n.b { color: green }'
    const lines = scope(css, LIGHT).split('\n')
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      expect(line.startsWith(LIGHT)).toBe(true)
    }
  })

  it('collapses a multi-line declaration body onto one line', () => {
    const out = scope('.a {\n  color: red;\n  background: blue\n}', LIGHT)
    expect(out).toBe(`${LIGHT} .a{color: red; background: blue}`)
  })

  it('ignores empty rules and trailing whitespace', () => {
    expect(scope('.a { }\n\n', LIGHT)).toBe('')
  })

  it('produces output that satisfies assertScoped', () => {
    const css = '/* c */\n.hljs { color: red }\n.hljs-keyword, .x { color: b }'
    expect(() => assert(scope(css, LIGHT), LIGHT, 'test.css')).not.toThrow()
  })
})

describe('assertScoped', () => {
  it('throws when a rule is not scoped', () => {
    expect(() => assert('.hljs{color: red}', LIGHT, 'test.css')).toThrow(
      /not scoped/,
    )
  })

  it('throws when only one selector of a list is scoped', () => {
    const css = `${LIGHT} .a,.b{color: red}`
    expect(() => assert(css, LIGHT, 'test.css')).toThrow(/"\.b"/)
  })

  it('accepts a fully scoped stylesheet', () => {
    const css = `${LIGHT} .a{color: red}\n${LIGHT} .b{color: blue}`
    expect(() => assert(css, LIGHT, 'test.css')).not.toThrow()
  })
})

describe('the two shipped themes do not collide', () => {
  it('scopes light and dark to mutually exclusive selectors', () => {
    const dark = ':root[data-theme="dark"]'
    const rule = '.hljs { background: #fff }'
    expect(scope(rule, LIGHT)).not.toContain(dark)
    expect(scope(rule, dark)).not.toContain(LIGHT)
  })
})
