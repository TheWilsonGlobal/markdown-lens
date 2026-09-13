/**
 * @vitest-environment jsdom
 *
 * Invariants for the resizable outline pane and its restacked header.
 *
 * Like layout.test.ts these read the COMPILED stylesheet: the handle overhangs
 * the pane's right edge, so whether it is grabbable depends on an `overflow`
 * declared in a different rule block, and which of two same-specificity rules
 * the bundler emitted last.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const CSS_PATH = resolve(__dirname, '../dist/webview.css')

let css = ''

beforeAll(() => {
  if (!existsSync(CSS_PATH)) {
    throw new Error(
      'dist/webview.css is missing - run `pnpm build` before the tests. ' +
        '`pnpm test` and `pnpm test:unit` both build first; only a bare ' +
        '`vitest run` can reach this branch.',
    )
  }
  css = readFileSync(CSS_PATH, 'utf8')
})

/** Every rule block whose selector list mentions `selector`. */
function rulesFor(selector: string): { at: number; body: string }[] {
  const found: { at: number; body: string }[] = []
  const re = /([^{}]+)\{([^}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = re.exec(css))) {
    const selectors = (match[1] ?? '')
      .split(',')
      .map(part => part.trim().split('\n').pop()?.trim() ?? '')
    if (selectors.includes(selector)) {
      found.push({ at: match.index, body: match[2] ?? '' })
    }
  }
  return found
}

/** Concatenated body of every rule for `selector`, in cascade order. */
function declarationsFor(selector: string): string {
  return rulesFor(selector)
    .map(rule => rule.body)
    .join('\n')
}

describe('resize handle geometry', () => {
  it('exists as a rule at all', () => {
    expect(rulesFor('.markdown-lens__side-resizer').length).toBeGreaterThan(0)
  })

  it('straddles the pane edge rather than sitting inside it', () => {
    // A handle flush with the border can only be grabbed from one side, and
    // the pointer aims at the border itself. Negative `right` is what puts
    // half the target on the document's side of the line.
    const body = declarationsFor('.markdown-lens__side-resizer')
    expect(body).toMatch(/right:\s*-\d/)
    expect(body).toMatch(/cursor:\s*col-resize/)
  })

  it('is wide enough to hit', () => {
    const width = /width:\s*(\d+)px/.exec(
      declarationsFor('.markdown-lens__side-resizer'),
    )
    expect(width).not.toBeNull()
    expect(Number(width?.[1])).toBeGreaterThanOrEqual(6)
  })

  it('is not clipped away by the pane it overhangs', () => {
    // The regression this guards: the pane gets `overflow: hidden` for the
    // scrolling list, and the handle silently becomes unclickable because the
    // half hanging over the document is cut off.
    const pane = declarationsFor('.markdown-lens__side-pane')
    expect(pane).toMatch(/overflow:\s*visible/)
    expect(pane).not.toMatch(/overflow:\s*hidden/)
  })

  it('sets touch-action so a drag is not stolen by scrolling', () => {
    expect(declarationsFor('.markdown-lens__side-resizer')).toMatch(
      /touch-action:\s*none/,
    )
  })

  it('hides itself when the outline is off-canvas', () => {
    expect(
      rulesFor('body.side-collapsed .markdown-lens__side-resizer').length,
    ).toBeGreaterThan(0)
  })
})

describe('drag state', () => {
  it('suppresses selection while the pointer is down', () => {
    // Without this the drag paints a text selection across every heading it
    // crosses, which then survives the mouseup.
    const body = declarationsFor('body.markdown-lens-resizing')
    expect(body).toMatch(/user-select:\s*none/)
    expect(body).toMatch(/cursor:\s*col-resize/)
  })

  it('kills the pane transition so the handle does not lag the pointer', () => {
    // The pane animates its transform for the collapse toggle; leaving that on
    // during a drag turns the whole sidebar into a rubber band.
    const rules = rulesFor(
      'body.markdown-lens-resizing .markdown-lens__side-pane',
    )
    expect(rules.length).toBeGreaterThan(0)
    expect(rules.map(rule => rule.body).join('\n')).toMatch(
      /transition:\s*none/,
    )
  })
})

describe('outline header stacking', () => {
  it('stacks its rows in a column', () => {
    // The find box must be BELOW the buttons by declaration, not as a side
    // effect of a flex-basis that a future control could disturb.
    expect(declarationsFor('.markdown-lens__side-header')).toMatch(
      /flex-direction:\s*column/,
    )
  })

  it('no longer forces the find box onto its own line with a 100% basis', () => {
    expect(declarationsFor('.markdown-lens__find--side')).not.toMatch(
      /flex:\s*1\s+0\s+100%/,
    )
  })

  it('right-aligns the action buttons', () => {
    expect(declarationsFor('.markdown-lens__side-actions')).toMatch(
      /justify-content:\s*flex-end/,
    )
  })

  it('sizes the header icons to the 16px codicon grid', () => {
    const body = declarationsFor('.markdown-lens__side-header-btn svg')
    expect(body).toMatch(/width:\s*16px/)
    expect(body).toMatch(/height:\s*16px/)
  })

  it('gives the find toggle a latched-on appearance', () => {
    expect(
      rulesFor('.markdown-lens__side-header-btn--active').length,
    ).toBeGreaterThan(0)
  })
})
