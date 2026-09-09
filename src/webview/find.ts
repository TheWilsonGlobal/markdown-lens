/**
 * Per-pane find widget.
 *
 * VS Code's own Ctrl+F cannot be used here: the webview is a separate document,
 * and the editor's find widget does not see into it. This is a minimal
 * equivalent scoped to whichever pane has focus, so Ctrl+F in the sidebar
 * searches headings and Ctrl+F in the body searches the rendered document.
 *
 * Matching is literal and case-insensitive. Highlights are real elements
 * (<mark>) wrapped around matched text nodes, so they survive theming and are
 * removed by unwrapping - the pane's own markup is never rewritten as a string,
 * which would destroy event listeners and rendered diagrams.
 */
import className from './class-name'
import { el } from './dom'

/** Nodes we must never descend into when collecting text to search. */
const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'SVG',
  'CANVAS',
  'BUTTON',
  'TEXTAREA',
  'INPUT',
])

export interface FindController {
  readonly element: HTMLElement
  open(): void
  close(): void
  isOpen(): boolean
  refresh(): void
}

/**
 * Build a find widget bound to `scope`.
 *
 * `scrollTo` is injected because the two panes scroll differently: the sidebar
 * scrolls itself, while the body scrolls the shared container.
 */
export function createFind(
  scope: HTMLElement,
  label: string,
  scrollTo: (target: HTMLElement) => void,
  /**
   * A persistent widget is always on screen (the outline's), so "close" means
   * clear the query rather than hide the control - hiding it would leave the
   * pane with no visible way to search again.
   */
  persistent = false,
): FindController {
  let matches: HTMLElement[] = []
  let activeIndex = -1
  let open = persistent

  const input = el('input', className.FIND_INPUT, {
    type: 'text',
    placeholder: `Find in ${label}`,
    'aria-label': `Find in ${label}`,
    spellcheck: 'false',
  }) as HTMLInputElement

  const count = el('span', className.FIND_COUNT)
  count.textContent = 'No results'

  const prevBtn = el('button', className.FIND_BTN, {
    type: 'button',
    title: 'Previous match (Shift+Enter)',
    'aria-label': 'Previous match',
  })
  prevBtn.textContent = '\u2191'

  const nextBtn = el('button', className.FIND_BTN, {
    type: 'button',
    title: 'Next match (Enter)',
    'aria-label': 'Next match',
  })
  nextBtn.textContent = '\u2193'

  const closeBtn = el('button', className.FIND_BTN, {
    type: 'button',
    title: 'Close (Escape)',
    'aria-label': 'Close find',
  })
  closeBtn.textContent = '\u2715'

  const widget = el('div', className.FIND)
  widget.hidden = !persistent
  widget.append(input, count, prevBtn, nextBtn, closeBtn)

  input.addEventListener('input', () => {
    runSearch(input.value)
  })

  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault()
      step(event.shiftKey ? -1 : 1)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  })

  prevBtn.addEventListener('click', () => step(-1))
  nextBtn.addEventListener('click', () => step(1))
  closeBtn.addEventListener('click', close)

  /** Remove every highlight, restoring the original text nodes. */
  function clearHighlights(): void {
    for (const mark of Array.from(
      scope.querySelectorAll<HTMLElement>(`.${className.FIND_MATCH}`),
    )) {
      const parent = mark.parentNode
      if (!parent) {
        continue
      }
      parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark)
      // Re-join the split text nodes so repeated searches do not fragment the
      // DOM further with every keystroke.
      parent.normalize()
    }
    matches = []
    activeIndex = -1
  }

  /** Collect the text nodes worth searching, in document order. */
  function textNodes(): Text[] {
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement
        if (!parent || SKIP_TAGS.has(parent.tagName)) {
          return NodeFilter.FILTER_REJECT
        }
        // Skip anything folded away or otherwise not rendered.
        if (parent.closest('[hidden]')) {
          return NodeFilter.FILTER_REJECT
        }
        return node.nodeValue && node.nodeValue.trim().length > 0
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT
      },
    })
    const found: Text[] = []
    let current = walker.nextNode()
    while (current) {
      found.push(current as Text)
      current = walker.nextNode()
    }
    return found
  }

  function runSearch(query: string): void {
    clearHighlights()
    const needle = query.trim().toLowerCase()
    if (needle.length === 0) {
      count.textContent = 'No results'
      return
    }

    for (const node of textNodes()) {
      const text = node.nodeValue ?? ''
      const haystack = text.toLowerCase()
      let from = 0
      let at = haystack.indexOf(needle, from)
      if (at < 0) {
        continue
      }
      // Split this text node into [before][mark][rest] repeatedly.
      let target: Text = node
      let consumed = 0
      while (at >= 0) {
        const localAt = at - consumed
        const after = target.splitText(localAt)
        const rest = after.splitText(needle.length)
        const mark = el('mark', className.FIND_MATCH)
        mark.textContent = after.nodeValue ?? ''
        after.parentNode?.replaceChild(mark, after)
        matches.push(mark)
        consumed = at + needle.length
        target = rest
        from = consumed
        at = haystack.indexOf(needle, from)
      }
    }

    if (matches.length === 0) {
      count.textContent = 'No results'
      return
    }
    activeIndex = 0
    highlightActive()
  }

  function highlightActive(): void {
    matches.forEach((mark, index) => {
      mark.classList.toggle(className.FIND_MATCH_ACTIVE, index === activeIndex)
    })
    const active = matches[activeIndex]
    if (active) {
      scrollTo(active)
    }
    count.textContent = `${activeIndex + 1} of ${matches.length}`
  }

  function step(delta: number): void {
    if (matches.length === 0) {
      return
    }
    activeIndex = (activeIndex + delta + matches.length) % matches.length
    highlightActive()
  }

  function openWidget(): void {
    open = true
    widget.hidden = false
    input.focus()
    input.select()
    if (input.value.trim().length > 0) {
      runSearch(input.value)
    }
  }

  function close(): void {
    clearHighlights()
    count.textContent = 'No results'
    if (persistent) {
      // Stays on screen; closing just empties the query.
      input.value = ''
      input.blur()
      return
    }
    open = false
    widget.hidden = true
  }

  return {
    element: widget,
    open: openWidget,
    close,
    isOpen: () => open,
    // Content changed underneath us: drop stale highlights, then re-run.
    refresh() {
      if (!open) {
        clearHighlights()
        return
      }
      runSearch(input.value)
    },
  }
}
