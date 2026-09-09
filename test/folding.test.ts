/**
 * @vitest-environment jsdom
 *
 * Folding is the one new feature with real algorithmic content: "which nodes
 * does this heading own" has to agree with how a reader perceives the document,
 * and the answer differs between the two panes (tree vs section).
 */
import { describe, it, expect, beforeEach } from 'vitest'
import className from '../src/webview/class-name'
import {
  buildBodyFolds,
  buildSideTree,
  headingLevel,
  sectionNodes,
  setAllSectionsCollapsed,
  setAllSideCollapsed,
  setSectionCollapsed,
  setSideItemCollapsed,
} from '../src/webview/folding'

function makeBody(html: string): HTMLElement {
  const host = document.createElement('article')
  host.innerHTML = html
  document.body.replaceChildren(host)
  return host
}

function heads(host: HTMLElement): HTMLElement[] {
  return Array.from(host.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))
}

/**
 * Mirror of renderSide()'s parallel-array construction.
 *
 * The row markup matters here: buildSideTree inserts the twistie into the
 * `.side-row` band, so a fixture built from a bare `<li><a>` would silently
 * grow no toggles at all.
 */
function makeSide(headings: HTMLElement[]): HTMLElement[] {
  const list = document.createElement('ul')
  const lis = headings.map(head => {
    const li = document.createElement('li')
    const row = document.createElement('a')
    row.className = className.SIDE_ROW
    const indent = document.createElement('span')
    indent.className = className.SIDE_INDENT
    const label = document.createElement('span')
    label.className = className.SIDE_LABEL
    label.textContent = head.textContent
    row.append(indent, label)
    li.append(row)
    list.append(li)
    return li
  })
  document.body.append(list)
  return lis
}

beforeEach(() => {
  document.body.replaceChildren()
})

describe('headingLevel', () => {
  it('reads the level from the tag name', () => {
    const host = makeBody('<h1>a</h1><h3>b</h3><h6>c</h6>')
    const [h1, h3, h6] = heads(host)
    expect(headingLevel(h1!)).toBe(1)
    expect(headingLevel(h3!)).toBe(3)
    expect(headingLevel(h6!)).toBe(6)
  })
})

describe('sectionNodes', () => {
  it('owns siblings up to the next same-or-shallower heading', () => {
    const host = makeBody(
      '<h2>A</h2><p>one</p><p>two</p><h2>B</h2><p>three</p>',
    )
    const [a] = heads(host)
    expect(sectionNodes(a!).map(n => n.textContent)).toEqual(['one', 'two'])
  })

  it('owns deeper headings and their content', () => {
    const host = makeBody(
      '<h2>A</h2><p>one</p><h3>A1</h3><p>two</p><h2>B</h2><p>three</p>',
    )
    const [a] = heads(host)
    expect(sectionNodes(a!).map(n => n.textContent)).toEqual([
      'one',
      'A1',
      'two',
    ])
  })

  it('stops at a shallower heading', () => {
    const host = makeBody('<h3>deep</h3><p>one</p><h2>up</h2><p>two</p>')
    const [deep] = heads(host)
    expect(sectionNodes(deep!).map(n => n.textContent)).toEqual(['one'])
  })

  it('returns nothing for a heading with no body', () => {
    const host = makeBody('<h2>A</h2><h2>B</h2>')
    const [a] = heads(host)
    expect(sectionNodes(a!)).toEqual([])
  })
})

describe('body section folding', () => {
  it('hides and restores a section', () => {
    const host = makeBody('<h2>A</h2><p>one</p><h2>B</h2><p>two</p>')
    const [a] = heads(host)
    setSectionCollapsed(a!, true)
    expect(host.querySelector('p')!.hidden).toBe(true)
    expect(a!.classList.contains(className.SECTION_COLLAPSED)).toBe(true)

    setSectionCollapsed(a!, false)
    expect(host.querySelector('p')!.hidden).toBe(false)
  })

  it('does not disturb a sibling section', () => {
    const host = makeBody(
      '<h2>A</h2><p id="p1">one</p><h2>B</h2><p id="p2">two</p>',
    )
    const [a] = heads(host)
    setSectionCollapsed(a!, true)
    expect(host.querySelector<HTMLElement>('#p2')!.hidden).toBe(false)
  })

  it('keeps a nested collapsed section collapsed when the parent reopens', () => {
    const host = makeBody(
      '<h2>A</h2><p id="p1">one</p><h3>A1</h3><p id="p2">two</p>',
    )
    const [a, a1] = heads(host)
    setSectionCollapsed(a1!, true)
    setSectionCollapsed(a!, true)
    setSectionCollapsed(a!, false)
    expect(host.querySelector<HTMLElement>('#p1')!.hidden).toBe(false)
    // A1's own content must stay hidden: it was collapsed independently.
    expect(host.querySelector<HTMLElement>('#p2')!.hidden).toBe(true)
  })

  it('only adds a toggle to headings that own content', () => {
    const host = makeBody('<h2>A</h2><p>one</p><h2>B</h2>')
    const list = heads(host)
    buildBodyFolds(list)
    expect(list[0]!.querySelector(`.${className.FOLD_TOGGLE}`)).not.toBeNull()
    expect(list[1]!.querySelector(`.${className.FOLD_TOGGLE}`)).toBeNull()
  })

  it('does not add a second toggle on rebuild', () => {
    const host = makeBody('<h2>A</h2><p>one</p>')
    const list = heads(host)
    buildBodyFolds(list)
    buildBodyFolds(list)
    expect(list[0]!.querySelectorAll(`.${className.FOLD_TOGGLE}`)).toHaveLength(
      1,
    )
  })

  it('collapses and expands every section', () => {
    const host = makeBody('<h2>A</h2><p>one</p><h2>B</h2><p>two</p>')
    const list = heads(host)
    setAllSectionsCollapsed(true, list)
    expect(Array.from(host.querySelectorAll('p')).every(p => p.hidden)).toBe(
      true,
    )
    setAllSectionsCollapsed(false, list)
    expect(Array.from(host.querySelectorAll('p')).some(p => p.hidden)).toBe(
      false,
    )
  })
})

describe('sidebar tree folding', () => {
  it('marks only items that own deeper items as branches', () => {
    const host = makeBody('<h2>A</h2><h3>A1</h3><h2>B</h2>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)
    expect(lis[0]!.classList.contains(className.SIDE_BRANCH)).toBe(true)
    expect(lis[1]!.classList.contains(className.SIDE_BRANCH)).toBe(false)
    expect(lis[2]!.classList.contains(className.SIDE_BRANCH)).toBe(false)
  })

  it('hides only descendants, not later siblings', () => {
    const host = makeBody('<h2>A</h2><h3>A1</h3><h2>B</h2>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)
    setSideItemCollapsed(lis[0]!, true, lis, list)
    expect(lis[1]!.hidden).toBe(true)
    expect(lis[2]!.hidden).toBe(false)
  })

  it('restores descendants on expand', () => {
    const host = makeBody('<h2>A</h2><h3>A1</h3><h2>B</h2>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)
    setSideItemCollapsed(lis[0]!, true, lis, list)
    setSideItemCollapsed(lis[0]!, false, lis, list)
    expect(lis[1]!.hidden).toBe(false)
  })

  it('keeps a nested collapsed branch hidden when its parent reopens', () => {
    // A > A1 > A1a, plus a sibling B.
    const host = makeBody('<h2>A</h2><h3>A1</h3><h4>A1a</h4><h2>B</h2>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)
    setSideItemCollapsed(lis[1]!, true, lis, list)
    setSideItemCollapsed(lis[0]!, true, lis, list)
    setSideItemCollapsed(lis[0]!, false, lis, list)
    expect(lis[1]!.hidden).toBe(false)
    // A1a stays hidden because A1 is still collapsed.
    expect(lis[2]!.hidden).toBe(true)
  })

  it('collapses and expands the whole tree', () => {
    const host = makeBody('<h2>A</h2><h3>A1</h3><h2>B</h2><h3>B1</h3>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)
    setAllSideCollapsed(true, lis, list)
    expect(lis[1]!.hidden).toBe(true)
    expect(lis[3]!.hidden).toBe(true)
    setAllSideCollapsed(false, lis, list)
    expect(lis[1]!.hidden).toBe(false)
    expect(lis[3]!.hidden).toBe(false)
  })

  it('sets aria-expanded on the toggle', () => {
    const host = makeBody('<h2>A</h2><h3>A1</h3>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)
    const toggle = lis[0]!.querySelector(`.${className.FOLD_TOGGLE}`)!
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    setSideItemCollapsed(lis[0]!, true, lis, list)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
  })
})

/**
 * The explorer's row anatomy. These are the invariants that make the pane look
 * like a tree rather than an indented list: a twistie column present on every
 * row, and the chevron living inside the row band rather than beside it.
 */
describe('explorer row structure', () => {
  it('puts the twistie inside the row, after the indent', () => {
    const host = makeBody('<h2>A</h2><h3>A1</h3>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)

    const row = lis[0]!.querySelector<HTMLElement>(`.${className.SIDE_ROW}`)!
    const kids = Array.from(row.children)
    expect(kids[0]!.className).toContain(className.SIDE_INDENT)
    expect(kids[1]!.className).toContain(className.SIDE_TWISTIE)
    expect(kids[2]!.className).toContain(className.SIDE_LABEL)
  })

  it('reserves a twistie column on leaf rows too', () => {
    // Without the spacer, a leaf's label slides left and rows at the same
    // depth stop sharing a left edge.
    const host = makeBody('<h2>A</h2><h3>A1</h3>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)

    const leaf = lis[1]!.querySelector<HTMLElement>(
      `.${className.SIDE_TWISTIE}`,
    )
    expect(leaf).not.toBeNull()
    expect(leaf!.className).toContain(className.SIDE_TWISTIE_SPACER)
    // A spacer is inert: no fold behaviour attached.
    expect(leaf!.classList.contains(className.FOLD_TOGGLE)).toBe(false)
  })

  it('gives branch rows a real toggle, not a spacer', () => {
    const host = makeBody('<h2>A</h2><h3>A1</h3>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)

    const twistie = lis[0]!.querySelector<HTMLElement>(
      `.${className.SIDE_TWISTIE}`,
    )!
    expect(twistie.classList.contains(className.FOLD_TOGGLE)).toBe(true)
    expect(twistie.classList.contains(className.SIDE_TWISTIE_SPACER)).toBe(
      false,
    )
  })

  it('folds when the twistie is clicked without following the row link', () => {
    const host = makeBody('<h2>A</h2><h3>A1</h3>')
    const list = heads(host)
    const lis = makeSide(list)
    buildSideTree(lis, list)

    const twistie = lis[0]!.querySelector<HTMLElement>(
      `.${className.FOLD_TOGGLE}`,
    )!
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    twistie.dispatchEvent(event)

    expect(lis[1]!.hidden).toBe(true)
    // The row is an anchor; navigating on a fold would jump the document.
    expect(event.defaultPrevented).toBe(true)
  })
})

/**
 * Real documents put tables, lists and code directly under a heading. The
 * screenshot that prompted this was a page of tables under an h1.
 */
describe('folding block-level content', () => {
  it('owns a table sitting directly under the heading', () => {
    const host = makeBody(
      '<h1>Title</h1><table><tbody><tr><td>x</td></tr></tbody></table><h2>Sub</h2>',
    )
    const [h1] = heads(host)
    expect(sectionNodes(h1!).map(n => n.tagName)).toContain('TABLE')
  })

  it('marks the table hidden when the section collapses', () => {
    const host = makeBody(
      '<h1>Title</h1><table><tbody><tr><td>x</td></tr></tbody></table>',
    )
    const [h1] = heads(host)
    setSectionCollapsed(h1!, true)
    expect(host.querySelector('table')!.hidden).toBe(true)
  })

  it('hides every block type a section owns', () => {
    const host = makeBody(
      '<h2>A</h2><table><tbody><tr><td>t</td></tr></tbody></table>' +
        '<pre><code>c</code></pre><ul><li>l</li></ul><blockquote>q</blockquote>',
    )
    const [a] = heads(host)
    setSectionCollapsed(a!, true)
    for (const tag of ['table', 'pre', 'ul', 'blockquote']) {
      expect(host.querySelector<HTMLElement>(tag)!.hidden, tag).toBe(true)
    }
  })
})
