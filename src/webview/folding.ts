/**
 * Folding for both panes.
 *
 * Two different things share one pair of shortcuts, because that is what the
 * equivalent VS Code commands do in the editor and the explorer respectively:
 *
 *   - In the TOC, folding is *tree* folding. A heading owns every following
 *     heading of a deeper level, so collapsing `## Usage` hides its `###`
 *     children in the list but leaves `## API` alone.
 *   - In the body, folding is *section* folding. A heading owns every sibling
 *     node up to the next heading of the same or shallower level, matching how
 *     VS Code folds Markdown sections in the editor.
 *
 * Both are pure DOM state - nothing is persisted, and re-rendering resets
 * everything, which is the same contract the rest of the webview follows.
 */
import className from './class-name'
import { el, svg } from './dom'
import { CHEVRON_ICON } from './icons'

/** Heading level from a tag name: `H2` -> 2. */
export function headingLevel(element: HTMLElement): number {
  return Number(element.tagName.slice(1)) || 1
}

/* -------------------------------------------------------------------------- */
/* Sidebar tree folding                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Give every TOC item that owns deeper items a disclosure toggle.
 *
 * `lis` and `heads` are parallel arrays - index i of one describes the same
 * heading as index i of the other - which is the invariant renderSide()
 * maintains.
 */
export function buildSideTree(lis: HTMLElement[], heads: HTMLElement[]): void {
  for (let i = 0; i < lis.length; i++) {
    const li = lis[i]
    const head = heads[i]
    if (!li || !head) {
      continue
    }
    const level = headingLevel(head)
    // Descendants are the run of following headings deeper than this one.
    let end = i + 1
    while (end < heads.length) {
      const next = heads[end]
      if (!next || headingLevel(next) <= level) {
        break
      }
      end++
    }
    const hasChildren = end > i + 1
    li.dataset.level = String(level)

    // The twistie goes inside the row, after the indent spacer and before the
    // label, so the chevron column lines up the way the explorer's does.
    const row = li.querySelector<HTMLElement>(`.${className.SIDE_ROW}`)
    const indent = li.querySelector<HTMLElement>(`.${className.SIDE_INDENT}`)
    if (!row) {
      continue
    }

    if (!hasChildren) {
      // A leaf still reserves the chevron's width; without the spacer, labels
      // at the same depth would not share a left edge.
      const spacer = el(
        'span',
        `${className.SIDE_TWISTIE} ${className.SIDE_TWISTIE_SPACER}`,
        { 'aria-hidden': 'true' },
      )
      row.insertBefore(spacer, indent?.nextSibling ?? row.firstChild)
      continue
    }

    li.classList.add(className.SIDE_BRANCH)
    const toggle = el(
      'span',
      `${className.SIDE_TWISTIE} ${className.FOLD_TOGGLE}`,
      {
        role: 'button',
        tabindex: '-1',
        'aria-expanded': 'true',
        'aria-label': 'Toggle section',
        title: 'Toggle section',
      },
    )
    const chevron = svg(CHEVRON_ICON)
    if (chevron) {
      toggle.append(chevron)
    }
    const toggleFold = (): void => {
      setSideItemCollapsed(
        li,
        !li.classList.contains(className.SIDE_COLLAPSED_ITEM),
        lis,
        heads,
      )
    }

    toggle.addEventListener('click', event => {
      // The row is itself a link; folding must not navigate.
      event.preventDefault()
      event.stopPropagation()
      toggleFold()
    })

    // An element with role="button" must respond to Enter and Space, which a
    // real <button> would give for free. `tabindex="-1"` is deliberate - the
    // row is already a link, and a second tab stop per outline row would make
    // keyboard traversal of a long document tedious - but it means this is
    // reachable by script focus and by the row itself, not by Tab. Without
    // these keys the twistie is announced as a button that cannot be pressed.
    toggle.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      toggleFold()
    })
    row.insertBefore(toggle, indent?.nextSibling ?? row.firstChild)
  }
}

/** Collapse or expand one TOC item, hiding or showing its descendants. */
export function setSideItemCollapsed(
  li: HTMLElement,
  collapsed: boolean,
  lis: HTMLElement[],
  heads: HTMLElement[],
): void {
  const index = lis.indexOf(li)
  if (index < 0) {
    return
  }
  const head = heads[index]
  if (!head) {
    return
  }
  li.classList.toggle(className.SIDE_COLLAPSED_ITEM, collapsed)
  const toggle = li.querySelector<HTMLElement>(`.${className.FOLD_TOGGLE}`)
  toggle?.setAttribute('aria-expanded', collapsed ? 'false' : 'true')

  const level = headingLevel(head)
  for (let i = index + 1; i < lis.length; i++) {
    const next = heads[i]
    const nextLi = lis[i]
    if (!next || !nextLi || headingLevel(next) <= level) {
      break
    }
    if (collapsed) {
      nextLi.hidden = true
    } else {
      // Re-expanding reveals direct descendants, but a nested item that is
      // itself collapsed keeps its own subtree hidden.
      nextLi.hidden = isHiddenByAncestor(i, lis, heads)
    }
  }
}

/** True when some collapsed ancestor of item `index` should keep it hidden. */
function isHiddenByAncestor(
  index: number,
  lis: HTMLElement[],
  heads: HTMLElement[],
): boolean {
  const head = heads[index]
  if (!head) {
    return false
  }
  let level = headingLevel(head)
  for (let i = index - 1; i >= 0; i--) {
    const candidate = heads[i]
    const candidateLi = lis[i]
    if (!candidate || !candidateLi) {
      continue
    }
    const candidateLevel = headingLevel(candidate)
    if (candidateLevel < level) {
      if (candidateLi.classList.contains(className.SIDE_COLLAPSED_ITEM)) {
        return true
      }
      level = candidateLevel
    }
  }
  return false
}

/** Collapse or expand every foldable TOC item. */
export function setAllSideCollapsed(
  collapsed: boolean,
  lis: HTMLElement[],
  heads: HTMLElement[],
): void {
  for (const li of lis) {
    if (li.classList.contains(className.SIDE_BRANCH)) {
      setSideItemCollapsed(li, collapsed, lis, heads)
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Body section folding                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The nodes a heading owns: every following sibling up to the next heading of
 * the same or a shallower level.
 */
export function sectionNodes(head: HTMLElement): HTMLElement[] {
  const level = headingLevel(head)
  const owned: HTMLElement[] = []
  let node = head.nextElementSibling
  while (node) {
    if (
      /^H[1-6]$/.test(node.tagName) &&
      headingLevel(node as HTMLElement) <= level
    ) {
      break
    }
    owned.push(node as HTMLElement)
    node = node.nextElementSibling
  }
  return owned
}

/** Give every body heading that owns content a disclosure toggle. */
export function buildBodyFolds(heads: HTMLElement[]): void {
  for (const head of heads) {
    if (sectionNodes(head).length === 0) {
      continue
    }
    if (head.querySelector(`.${className.FOLD_TOGGLE}`)) {
      continue
    }
    const toggle = el('button', className.FOLD_TOGGLE, {
      type: 'button',
      'aria-expanded': 'true',
      'aria-label': 'Fold section',
      title: 'Fold section',
    })
    toggle.addEventListener('click', event => {
      event.preventDefault()
      event.stopPropagation()
      setSectionCollapsed(
        head,
        !head.classList.contains(className.SECTION_COLLAPSED),
      )
    })
    head.append(toggle)
  }
}

/** Collapse or expand one body section. */
export function setSectionCollapsed(
  head: HTMLElement,
  collapsed: boolean,
): void {
  head.classList.toggle(className.SECTION_COLLAPSED, collapsed)
  const toggle = head.querySelector<HTMLElement>(`.${className.FOLD_TOGGLE}`)
  toggle?.setAttribute('aria-expanded', collapsed ? 'false' : 'true')
  for (const node of sectionNodes(head)) {
    node.hidden = collapsed
  }
  if (!collapsed) {
    // Nested sections that are themselves collapsed must stay collapsed.
    for (const node of sectionNodes(head)) {
      if (
        /^H[1-6]$/.test(node.tagName) &&
        node.classList.contains(className.SECTION_COLLAPSED)
      ) {
        for (const inner of sectionNodes(node)) {
          inner.hidden = true
        }
      }
    }
  }
}

/** Collapse or expand every body section. */
export function setAllSectionsCollapsed(
  collapsed: boolean,
  heads: HTMLElement[],
): void {
  // Outermost first so nested re-expansion sees correct ancestor state.
  for (const head of heads) {
    setSectionCollapsed(head, collapsed)
  }
}
