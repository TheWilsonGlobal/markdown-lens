/**
 * @vitest-environment jsdom
 *
 * Layout invariants for the two-pane shell.
 *
 * These are the rules that broke twice while the panes were being split apart,
 * and neither break was visible to a unit test of the logic: the sidebar's
 * width was reserved twice (a dead gutter down the left of every document), and
 * the base rule was emitted after the narrow-window override that it shares
 * specificity with (the outline sat on top of the text below 960px).
 *
 * So these assertions run against the COMPILED stylesheet in dist/, not the
 * source: ordering bugs only exist after the bundler has concatenated
 * everything, and reading style.css would not see them.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const CSS_PATH = resolve(__dirname, '../dist/webview.css')

let css = ''

beforeAll(() => {
  if (!existsSync(CSS_PATH)) {
    throw new Error(
      `dist/webview.css is missing - run \`pnpm build\` before the tests. ` +
        `These assertions are about the compiled cascade, so there is nothing ` +
        `meaningful to check without it. Note that \`pnpm test\` and ` +
        `\`pnpm test:unit\` both build first; only a bare \`vitest run\` can ` +
        `reach this branch.`,
    )
  }
  css = readFileSync(CSS_PATH, 'utf8')
})

/**
 * Normalise a selector to what it MEANS, not how it is spelled.
 *
 * These assertions kept breaking on serialisation rather than on behaviour:
 * whether the bundler puts spaces around a child combinator, and whether it
 * rewrites `::before` to the legacy `:before`, are both its business and both
 * have changed underneath this file. Collapsing those differences on each side
 * of the comparison means the tests only fail when the CSS actually does.
 */
function normalizeSelector(selector: string): string {
  return selector
    .trim()
    .replace(/::/g, ':')
    .replace(/\s*([>+~])\s*/g, '$1')
    .replace(/\s+/g, ' ')
}

/** Every rule block whose selector list mentions `selector`. */
function rulesFor(selector: string): { at: number; body: string }[] {
  const found: { at: number; body: string }[] = []
  const wanted = normalizeSelector(selector)
  const re = /([^{}]+)\{([^}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = re.exec(css))) {
    const selectors = (match[1] ?? '')
      .split(',')
      .map(part => normalizeSelector(part.split('\n').pop() ?? ''))
    if (selectors.includes(wanted)) {
      found.push({ at: match.index, body: match[2] ?? '' })
    }
  }
  return found
}

describe('document pane geometry', () => {
  it('reserves the sidebar width exactly once', () => {
    // The regression: `left: var(--side-width)` AND a padding-left of the same
    // width, which double-counts and leaves a visible gutter.
    const padded = rulesFor('.markdown-lens__body').filter(rule =>
      /padding-left:\s*var\(--side-width\)/.test(rule.body),
    )
    expect(padded).toHaveLength(0)
  })

  it('positions the document pane against the sidebar width', () => {
    const positioned = rulesFor('.markdown-lens__body').filter(rule =>
      /left:\s*var\(--side-width\)/.test(rule.body),
    )
    expect(positioned).toHaveLength(1)
  })

  it('lets the narrow-window override win over the base rule', () => {
    // Same specificity, so source order decides. The base rule must come
    // first, or the outline overlaps the text below 960px.
    const all = rulesFor('.markdown-lens__body')
    const base = all.find(rule => /left:\s*var\(--side-width\)/.test(rule.body))
    const overrides = all.filter(rule => /left:\s*0/.test(rule.body))

    expect(base).toBeDefined()
    expect(overrides.length).toBeGreaterThan(0)
    for (const override of overrides) {
      expect(override.at).toBeGreaterThan(base!.at)
    }
  })

  it('gives the document pane its own scrollbar', () => {
    const scrollable = rulesFor('.markdown-lens__body').filter(rule =>
      /overflow:\s*auto/.test(rule.body),
    )
    expect(scrollable).toHaveLength(1)
  })
})

describe('outline pane geometry', () => {
  it('makes the pane the fixed-width column, not the list', () => {
    const pane = rulesFor('.markdown-lens__side-pane').filter(rule =>
      /width:\s*var\(--side-width\)/.test(rule.body),
    )
    expect(pane).toHaveLength(1)
  })

  it('slides the pane out of view when collapsed, not the bare list', () => {
    // The list is nested inside the pane now: transforming both would move the
    // headings twice as far as the pane they sit in.
    const paneCollapse = rulesFor(
      'body.side-collapsed .markdown-lens__side-pane',
    )
    const listCollapse = rulesFor('body.side-collapsed .markdown-lens__side')
    expect(paneCollapse.length).toBeGreaterThan(0)
    expect(listCollapse).toHaveLength(0)
  })

  it('overlays the pane on narrow windows', () => {
    // esbuild shortens `translateX(-100%)` to `translate(-100%)`, so match the
    // offset rather than the function name.
    expect(css).toMatch(
      /@media[^{]*max-width:\s*960px[^{]*\{[\s\S]*?\.markdown-lens__side-pane\s*\{[^}]*translate[XY]?\(-100%\)/,
    )
  })

  it('scrolls the heading list inside the pane', () => {
    const nested = rulesFor('.markdown-lens__side-pane > .markdown-lens__side')
    expect(nested.length).toBeGreaterThan(0)
    // It must stop being its own absolutely-positioned column.
    expect(nested.some(rule => /position:\s*static/.test(rule.body))).toBe(true)
  })
})

describe('outline header', () => {
  it('does not scroll with the headings', () => {
    const header = rulesFor('.markdown-lens__side-header')
    expect(header.length).toBeGreaterThan(0)
    // flex: 0 0 auto keeps it at its natural height beside a flexing list.
    expect(header.some(rule => /flex:\s*0\s+0\s+auto/.test(rule.body))).toBe(
      true,
    )
  })

  it('renders the outline find flat, without the floating widget chrome', () => {
    const sideFind = rulesFor('.markdown-lens__find--side')
    expect(sideFind.length).toBeGreaterThan(0)
    expect(sideFind.some(rule => /box-shadow:\s*none/.test(rule.body))).toBe(
      true,
    )
  })

  it('keeps the document find floating over the content', () => {
    const bodyFind = rulesFor('.markdown-lens__find--body')
    expect(bodyFind.length).toBeGreaterThan(0)
    expect(bodyFind.some(rule => /position:\s*absolute/.test(rule.body))).toBe(
      true,
    )
  })
})

/**
 * Explorer look-and-feel, asserted against the compiled stylesheet.
 *
 * The point of these is that the pane reads as a VS Code tree: uniform row
 * height, a hover band that spans the full width, and selection colours taken
 * from the list.* theme variables rather than invented ones.
 */
describe('explorer styling', () => {
  it('gives every row the same fixed height', () => {
    const row = rulesFor('.markdown-lens__side-row')
    expect(row.length).toBeGreaterThan(0)
    expect(
      row.some(rule => /height:\s*var\(--row-height\)/.test(rule.body)),
    ).toBe(true)
  })

  it('indents with a spacer rather than padding the label', () => {
    // Padding on the label would start the hover band mid-pane.
    const label = rulesFor('.markdown-lens__side-label')
    expect(label.some(rule => /padding-left:\s*[0-9]/.test(rule.body))).toBe(
      false,
    )
  })

  it('paints hover on the whole row band', () => {
    const hover = rulesFor('.markdown-lens__side-row:hover')
    expect(hover.length).toBeGreaterThan(0)
    expect(
      hover.some(rule => /--vscode-list-hoverBackground/.test(rule.body)),
    ).toBe(true)
  })

  it('takes selection colours from the list theme variables', () => {
    expect(css).toMatch(/--vscode-list-activeSelectionBackground/)
    expect(css).toMatch(/--vscode-list-inactiveSelectionBackground/)
  })

  it('truncates long headings instead of wrapping them', () => {
    // The source clamped to two lines, which breaks the uniform row rhythm.
    const label = rulesFor('.markdown-lens__side-label')
    expect(
      label.some(rule => /text-overflow:\s*ellipsis/.test(rule.body)),
    ).toBe(true)
    expect(css).not.toMatch(/-webkit-line-clamp/)
  })

  it('scopes the CSS triangle to body headings so the chevron stands alone', () => {
    // The sidebar twistie also carries FOLD_TOGGLE; an unscoped ::before would
    // paint a triangle next to the chevron on every branch row.
    //
    const triangles = rulesFor('.markdown-lens__fold-toggle::before')
    expect(triangles).toHaveLength(0)
    expect(
      rulesFor(
        '.markdown-lens__markdown-content .markdown-lens__fold-toggle::before',
      ).length,
    ).toBeGreaterThan(0)
  })

  it('puts the find box on its own row below the actions', () => {
    // This used to lean on `flex: 1 0 100%` to force a wrap in a flex ROW,
    // which made the stacking order a side effect of a basis value. The header
    // is a column now, so the order is stated rather than inferred - but the
    // find box must still not be the thing that flexes, or it would eat the
    // height the heading list needs.
    expect(
      rulesFor('.markdown-lens__side-header').some(rule =>
        /flex-direction:\s*column/.test(rule.body),
      ),
    ).toBe(true)
    const find = rulesFor('.markdown-lens__find--side')
    expect(find.some(rule => /flex:\s*0\s+0\s+auto/.test(rule.body))).toBe(true)
    // And only ONE rule may set flex, or the later one silently wins.
    expect(find.filter(rule => /(^|;)\s*flex:/.test(rule.body))).toHaveLength(1)
  })

  it('lets hidden beat the find widget display rule', () => {
    // `.markdown-lens__find` sets `display: flex`, which outranks the UA
    // `[hidden]` rule - the box would stay on screen when toggled off.
    const hidden = rulesFor('.markdown-lens__find--side[hidden]')
    expect(hidden.length).toBeGreaterThan(0)
    expect(hidden.some(rule => /display:\s*none/.test(rule.body))).toBe(true)
  })
})

/**
 * Toolbar placement.
 *
 * The fold-all button shipped with no rule of its own, so it was statically
 * positioned inside a fixed-position toolbar and rendered at the top-left -
 * on top of the outline header. Nothing caught it because no test asserted
 * that every toolbar button is actually placed.
 */
describe('toolbar placement', () => {
  it('positions the fold-all button explicitly', () => {
    const foldAll = rulesFor('.markdown-lens__btn--fold-all')
    expect(foldAll.length).toBeGreaterThan(0)
    expect(
      foldAll.some(rule => /position:\s*(absolute|fixed)/.test(rule.body)),
    ).toBe(true)
  })

  it('places fold-all to the left of the raw toggle', () => {
    // Both are pinned to the right edge, so "left of" means a larger offset.
    const offset = (selector: string): number => {
      for (const rule of rulesFor(selector)) {
        const match = /right:\s*(\d+)px/.exec(rule.body)
        if (match) {
          return Number(match[1])
        }
      }
      return Number.NaN
    }
    const foldAll = offset('.markdown-lens__btn--fold-all')
    const raw = offset('.markdown-lens__btn--code-toggle')
    expect(Number.isNaN(foldAll)).toBe(false)
    expect(Number.isNaN(raw)).toBe(false)
    expect(foldAll).toBeGreaterThan(raw)
  })

  it('leaves no toolbar button unpositioned', () => {
    // A static child of the fixed toolbar lands at the top-left, over the
    // outline. Every button must say where it goes.
    for (const selector of [
      '.markdown-lens__btn--side-expand',
      '.markdown-lens__btn--width',
      '.markdown-lens__btn--font-size',
      '.markdown-lens__btn--fold-all',
      '.markdown-lens__btn--code-toggle',
      '.markdown-lens__btn--go-top',
    ]) {
      const rules = rulesFor(selector)
      expect(
        rules.some(rule => /position:\s*(absolute|fixed)/.test(rule.body)),
        `${selector} is not positioned`,
      ).toBe(true)
    }
  })
})

/**
 * Width and font-size controls, plus the outline header rework.
 */
describe('width and font-size controls', () => {
  it('positions both new buttons left of the fold-all toggle', () => {
    const offset = (selector: string): number => {
      for (const rule of rulesFor(selector)) {
        const match = /right:\s*(\d+)px/.exec(rule.body)
        if (match) {
          return Number(match[1])
        }
      }
      return Number.NaN
    }
    const foldAll = offset('.markdown-lens__btn--fold-all')
    const font = offset('.markdown-lens__btn--font-size')
    const width = offset('.markdown-lens__btn--width')

    // Pinned right, so "further left" is a larger offset.
    expect(font).toBeGreaterThan(foldAll)
    expect(width).toBeGreaterThan(font)
  })

  it('drives content width through the existing centered class', () => {
    // Full width is the ABSENCE of the max-width constraint, so there must be
    // no competing full-width rule that could disagree with the host setting.
    const centered = rulesFor('.markdown-lens__markdown-content.centered')
    expect(centered.length).toBeGreaterThan(0)
    expect(centered.some(rule => /max-width:\s*900px/.test(rule.body))).toBe(
      true,
    )
  })

  it('scales the article via a variable, not a hard-coded size', () => {
    // An inline font-size on the element would be wiped by the next innerHTML
    // re-render; a variable on the container survives it.
    const article = rulesFor('.markdown-lens__markdown-content')
    expect(
      article.some(rule =>
        /font-size:\s*var\(--content-font-size/.test(rule.body),
      ),
    ).toBe(true)
  })

  it('hides the font panel until it is opened', () => {
    const hidden = rulesFor('.markdown-lens__font-panel[hidden]')
    expect(hidden.some(rule => /display:\s*none/.test(rule.body))).toBe(true)
  })
})

describe('outline header', () => {
  it('never scrolls the heading list sideways', () => {
    // A deep row used to widen the pane; the resulting scroll offset clipped
    // the LEFT edge of every other label.
    const side = rulesFor('.markdown-lens__side')
    expect(side.some(rule => /overflow-x:\s*hidden/.test(rule.body))).toBe(true)
  })

  it('lets the label absorb the squeeze rather than overflow', () => {
    // Without min-width:0 a flex item refuses to shrink below its content,
    // which is what pushed the row past the pane edge.
    const label = rulesFor('.markdown-lens__side-label')
    expect(label.some(rule => /min-width:\s*0/.test(rule.body))).toBe(true)
  })
})

describe('hidden content stays hidden', () => {
  it('overrides the table display rule when folded', () => {
    // `[hidden]` in the UA sheet is a bare attribute selector, so the
    // class-qualified `display: block` on tables outranked it and collapsed
    // sections kept showing their tables.
    const guard = rulesFor('.markdown-lens__markdown-content [hidden]')
    expect(guard.length).toBeGreaterThan(0)
    expect(guard.some(rule => /display:\s*none/.test(rule.body))).toBe(true)
  })

  it('declares the guard after the table rule that fights it', () => {
    // Equal specificity would be decided by source order, so the guard has to
    // come later even though it is also more specific.
    const table = rulesFor('.markdown-lens__markdown-content table')
    const guard = rulesFor('.markdown-lens__markdown-content [hidden]')
    const tableAt = table.find(rule => /display:\s*block/.test(rule.body))
    expect(tableAt).toBeDefined()
    expect(guard[0]!.at).toBeGreaterThan(tableAt!.at)
  })
})

describe('outline header actions', () => {
  it('keeps the fold toggle visible without hovering', () => {
    // It is the only control in the header; hiding it until hover made the
    // whole collapse/expand feature undiscoverable.
    const actions = rulesFor('.markdown-lens__side-actions')
    expect(actions.length).toBeGreaterThan(0)
    expect(actions.some(rule => /opacity:\s*0\b/.test(rule.body))).toBe(false)
  })

  it('has no hover rule left to reveal them', () => {
    expect(css).not.toMatch(/side-pane:hover\s+\.markdown-lens__side-actions/)
  })
})

/**
 * Graphviz is the one diagram renderer that never sees the theme. Mermaid is
 * re-rendered with a dark palette on a theme change; @viz-js/viz emits black
 * strokes and text with no background of its own, so under a dark theme it is
 * dark-on-dark unless the stylesheet puts a light plate behind it.
 */
describe('graphviz keeps a light plate in every theme', () => {
  it('plates the inline diagram', () => {
    // The minifier strips the quotes from the attribute value, so match the
    // compiled spelling rather than the source's.
    const rules = rulesFor(
      '.markdown-lens__markdown-content pre.markdown-lens__graphviz[data-graphviz-status=ready] svg',
    )
    expect(rules.length, 'no plate rule for inline graphviz').toBeGreaterThan(0)
    expect(rules.some(rule => /background:\s*#fff/i.test(rule.body))).toBe(true)
  })

  it('plates the zoomed diagram', () => {
    const rules = rulesFor(
      '.markdown-lens__diagram-stage svg.markdown-lens__graphviz-svg',
    )
    expect(rules.length, 'no plate rule for zoomed graphviz').toBeGreaterThan(0)
    expect(rules.some(rule => /background:\s*#fff/i.test(rule.body))).toBe(true)
  })

  it('does not plate mermaid, which themes itself', () => {
    // A white plate under a dark-themed mermaid diagram shows as a box.
    const stage = rulesFor('.markdown-lens__diagram-stage svg')
    expect(stage.some(rule => /background:\s*#fff/i.test(rule.body))).toBe(
      false,
    )
  })

  it('does not use a theme-dependent token for the plate', () => {
    // --vscode-editor-background resolves DARK under a dark theme, which
    // reproduces the exact failure the plate exists to prevent.
    const stage = rulesFor(
      '.markdown-lens__diagram-stage svg.markdown-lens__graphviz-svg',
    )
    for (const rule of stage) {
      expect(rule.body).not.toContain('--vscode-editor-background')
    }
  })
})
