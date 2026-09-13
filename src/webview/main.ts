/**
 * markdown-lens webview client.
 *
 * A port of md-reader's src/main.ts to the VS Code webview environment. The
 * behaviour is the source's: TOC sidebar with injected head anchors, 100ms
 * throttled scroll-spy with hover suppression, the <=960px overlay fold, the
 * toolbar (side toggle / raw toggle / go-top past 640px), per-block copy, the
 * image lightbox and the centered-content toggle.
 *
 * Structural divergences forced by the webview, each marked at its site:
 *
 * 1. The source scrolled `document`. A webview's body does not scroll here -
 *    an explicit `.markdown-lens__scroll-container` does - so every scroll read,
 *    write and listener is against that container.
 * 2. The source polled the page for changes and re-ran markdown-it in place.
 *    Here the host pushes `update` messages; rendering is entirely host-side.
 * 3. Headings arrive with no ids and no anchors: both are injected here using
 *    the shared slug algorithm, so the host and webview agree on every slug.
 * 4. Navigation is forbidden. Links post `openLink` to the host; only in-page
 *    anchors are handled locally.
 */
import './style.css'
import type {
  HostToWebviewMessage,
  PreviewSettings,
  PreviewTheme,
  WebviewToHostMessage,
} from '../preview/messages'
import { getDecodeContent, githubSlug, type IdCache } from '../render/slug'
import className, { SOURCE_LINE_ATTR } from './class-name'
import { el, svg, throttle } from './dom'
import {
  CODE_ICON,
  COLLAPSE_ALL_ICON,
  EXPAND_ALL_ICON,
  FONT_SIZE_ICON,
  GO_TOP_ICON,
  OPEN_SOURCE_ICON,
  SEARCH_ICON,
  SIDE_ICON,
  WIDTH_ICON,
} from './icons'
import { renderDiagrams, renderMermaid } from './diagrams'
import {
  closeImageViewer,
  handleImageClick,
  isImageViewerOpen,
} from './img-viewer'
import {
  closeDiagramViewer,
  handleDiagramClick,
  isDiagramViewerOpen,
} from './diagram-viewer'
import { createFind, type FindController } from './find'
import {
  buildBodyFolds,
  buildSideTree,
  headingLevel,
  setAllSectionsCollapsed,
  setAllSideCollapsed,
} from './folding'

/* -------------------------------------------------------------------------- */
/* VS Code API                                                                 */
/* -------------------------------------------------------------------------- */

interface VsCodeApi {
  postMessage(message: WebviewToHostMessage): void
  getState(): PersistedState | undefined
  setState(state: PersistedState): void
}

declare function acquireVsCodeApi(): VsCodeApi

/** Persisted across tab hide/show, per the webview state API. */
interface PersistedState {
  scrollTop?: number
  raw?: boolean
  fullWidth?: boolean
  fontSize?: number
  sideWidth?: number
}

const vscodeApi = acquireVsCodeApi()

function post(message: WebviewToHostMessage): void {
  vscodeApi.postMessage(message)
}

/* -------------------------------------------------------------------------- */
/* Constants ported from the source                                            */
/* -------------------------------------------------------------------------- */

/** Scroll offset past which the go-top button appears. */
const GO_TOP_THRESHOLD = 640

/** Scroll-spy throttle interval. */
const SCROLL_THROTTLE_MS = 100

/** Viewport width at or below which the sidebar becomes an overlay. */
const NARROW_BREAKPOINT = 960

/** The source's scroll-spy section offset fudge. */
const SECTION_OFFSET = -20

/** How long the copy button shows its success icon. */
const COPIED_DURATION_MS = 1000

/* -------------------------------------------------------------------------- */
/* State                                                                       */
/* -------------------------------------------------------------------------- */

let settings: PreviewSettings | null = null
let theme: PreviewTheme = 'light'
let sourceText = ''

let headElements: HTMLElement[] = []
/**
 * Alternative spellings of each heading's anchor, mapped to the heading.
 *
 * A `.md` file's own in-page links are written by hand or pasted from a repo
 * page, so they carry GitHub's slug, not the percent-encoded id this preview
 * assigns. Rather than teach the lookup to re-slug every heading on every
 * click, `renderSide` records the alternatives once while it already has the
 * heading text in hand.
 */
let anchorAliases = new Map<string, HTMLElement>()
let sideLiElements: HTMLElement[] = []
let targetIndex: number | null = null
let isSideHover = false
let isRaw = false

/**
 * Set while the webview scrolls itself (anchor jump, restored position, or a
 * host `scrollToLine`). The scroll handler checks it and skips posting
 * `revealLine`, which is what stops the editor and the preview from shoving
 * each other back and forth. Cleared on a timer because smooth scrolling emits
 * scroll events long after the call that started it returns.
 */
let programmaticScrollUntil = 0

/** Line last reported to the host, so we do not spam identical reveals. */
let lastRevealedLine: number | null = null

/* -------------------------------------------------------------------------- */
/* Shell                                                                       */
/* -------------------------------------------------------------------------- */

const root = document.getElementById('markdown-lens-root')
if (!root) {
  throw new Error(
    'markdown-lens: #markdown-lens-root is missing from the shell',
  )
}

/**
 * Divergence 1: an explicit scroll container. `document.documentElement` does
 * not scroll in the webview shell, so an element inside the shell must own the
 * scrolling.
 *
 * Divergence 5: the two panes scroll INDEPENDENTLY. Originally both rode this
 * one container, so scrolling the outline dragged the document with it. The
 * sidebar and the body are now each their own scroll parent (see the
 * `.markdown-lens__body` rule in style.css), and `scrollContainer` is an alias for
 * the body: every scroll read and write below concerns the document pane, so
 * pointing the alias at `body` keeps those call sites correct by construction
 * rather than by twelve separate edits.
 */
const outer = el('div', className.SCROLL_CONTAINER)

/**
 * The outline is a pane, not just a list: it owns a header (its own find input
 * and fold-all buttons) above a scrolling <ul>. The header must not scroll with
 * the headings, and a <ul> cannot legally contain one, hence the wrapper.
 */
const sidePane = el('div', className.SIDE_PANE)
const sideHeader = el('div', className.SIDE_HEADER)
const side = el('ul', className.MD_SIDE)
side.setAttribute('aria-label', 'Table of contents')

/**
 * Drag handle straddling the pane's right edge.
 *
 * It is a `separator` rather than a bare div so a screen reader announces it
 * and the arrow keys below are the expected interaction; the pane's width is
 * one CSS variable, so the handle only ever writes that.
 */
const sideResizer = el('div', className.SIDE_RESIZER, {
  role: 'separator',
  'aria-orientation': 'vertical',
  'aria-label': 'Resize outline sidebar',
  tabindex: '0',
})

sidePane.append(sideHeader, side, sideResizer)

const content = el('article', className.MD_CONTENT)
const rawView = el('pre', className.MD_RAW)
rawView.hidden = true

const body = el('main', className.MD_BODY)
body.append(content, rawView)

/** The document pane's scroll parent. The sidebar scrolls itself. */
const scrollContainer = body

outer.append(sidePane, body)

/* Toolbar */
const sideExpandBtn = el(
  'button',
  `${className.MD_BUTTON} ${className.SIDE_EXPAND_BTN}`,
  {
    title: 'Expand side',
    'aria-label': 'Toggle outline sidebar',
    type: 'button',
  },
)
const sideIcon = svg(SIDE_ICON)
if (sideIcon) {
  sideExpandBtn.append(sideIcon)
}

const rawToggleBtn = el(
  'button',
  `${className.MD_BUTTON} ${className.CODE_TOGGLE_BTN}`,
  {
    title: 'Toggle raw',
    'aria-label': 'Toggle raw Markdown source',
    type: 'button',
  },
)
const codeIcon = svg(CODE_ICON)
if (codeIcon) {
  rawToggleBtn.append(codeIcon)
}

/**
 * The way out of the preview.
 *
 * This extension is the DEFAULT editor for markdown, so without this button the
 * only routes back to an editable buffer are "Reopen Editor With..." and a
 * hand-written `workbench.editorAssociations` entry. The raw toggle above is
 * not a substitute: it renders the source into a non-editable <pre>, which
 * looks like the exit and absorbs the attempt to find one.
 */
const openSourceBtn = el(
  'button',
  `${className.MD_BUTTON} ${className.OPEN_SOURCE_BTN}`,
  {
    title: 'Open source in text editor (Alt+Shift+O)',
    'aria-label': 'Open source in text editor',
    type: 'button',
  },
)
const openSourceIcon = svg(OPEN_SOURCE_ICON)
if (openSourceIcon) {
  openSourceBtn.append(openSourceIcon)
}

const goTopBtn = el(
  'button',
  `${className.MD_BUTTON} ${className.GO_TOP_BTN}`,
  {
    title: 'Go top',
    'aria-label': 'Scroll to top',
    type: 'button',
  },
)
const goTopIcon = svg(GO_TOP_ICON)
if (goTopIcon) {
  goTopBtn.append(goTopIcon)
}
goTopBtn.hidden = true

const widthBtn = el('button', `${className.MD_BUTTON} ${className.WIDTH_BTN}`, {
  title: 'Toggle full width',
  'aria-label': 'Toggle full window width',
  type: 'button',
})
const widthIcon = svg(WIDTH_ICON)
if (widthIcon) {
  widthBtn.append(widthIcon)
}

const fontSizeBtn = el(
  'button',
  `${className.MD_BUTTON} ${className.FONT_SIZE_BTN}`,
  {
    title: 'Font size',
    'aria-label': 'Change font size',
    'aria-expanded': 'false',
    type: 'button',
  },
)
const fontSizeIcon = svg(FONT_SIZE_ICON)
if (fontSizeIcon) {
  fontSizeBtn.append(fontSizeIcon)
}

const foldAllBtn = el(
  'button',
  `${className.MD_BUTTON} ${className.FOLD_ALL_BTN}`,
  {
    title: 'Collapse all (Ctrl+K Ctrl+0) / Expand all (Ctrl+K Ctrl+J)',
    'aria-label': 'Collapse or expand all sections',
    type: 'button',
  },
)
foldAllBtn.textContent = '\u00b1'

const buttonWrap = el('div', className.BUTTON_WRAP_ELE)
buttonWrap.append(
  sideExpandBtn,
  widthBtn,
  fontSizeBtn,
  foldAllBtn,
  rawToggleBtn,
  openSourceBtn,
  goTopBtn,
)

root.append(buttonWrap, outer)

/* -------------------------------------------------------------------------- */
/* Pane focus                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Exactly one pane is "focused" at a time, and it decides where Ctrl+F and the
 * folding shortcuts land. Clicking either pane selects it; the body starts
 * selected so the shortcuts work before the user clicks anything.
 *
 * This is deliberately independent of DOM focus: clicking a link or a code
 * block moves DOM focus around inside a pane, but the pane selection should
 * not flicker as it does so.
 */
type Pane = 'side' | 'body'
let focusedPane: Pane = 'body'

function setFocusedPane(pane: Pane): void {
  focusedPane = pane
  side.classList.toggle(className.PANE_FOCUSED, pane === 'side')
  body.classList.toggle(className.PANE_FOCUSED, pane === 'body')
}

side.addEventListener('mousedown', () => setFocusedPane('side'))
body.addEventListener('mousedown', () => setFocusedPane('body'))
// Keyboard users reach a pane by tabbing into it.
side.addEventListener('focusin', () => setFocusedPane('side'))
body.addEventListener('focusin', () => setFocusedPane('body'))

setFocusedPane('body')

/* -------------------------------------------------------------------------- */
/* Find                                                                        */
/* -------------------------------------------------------------------------- */

/* Each pane scrolls itself, so each scrolls its own matches into view. */
const sideFind: FindController = createFind(
  side,
  'outline',
  target => {
    target.scrollIntoView({ block: 'center' })
  },
  true,
)
const bodyFind: FindController = createFind(content, 'document', target => {
  target.scrollIntoView({ block: 'center' })
})

/**
 * The outline's find lives in its header and is ALWAYS visible - it is the
 * primary way to filter a long TOC, so hiding it behind Ctrl+F would bury it.
 * The document's find floats over the content and stays hidden until asked
 * for, matching how VS Code's own find widget behaves in an editor.
 */
sideFind.element.classList.add(`${className.FIND}--side`)
sideHeader.append(sideFind.element)

root.append(bodyFind.element)
bodyFind.element.classList.add(`${className.FIND}--body`)

function activeFind(): FindController {
  return focusedPane === 'side' ? sideFind : bodyFind
}

/* -------------------------------------------------------------------------- */
/* Folding                                                                     */
/* -------------------------------------------------------------------------- */

/** Collapse or expand everything in the focused pane. */
function foldAll(collapsed: boolean): void {
  if (focusedPane === 'side') {
    setAllSideCollapsed(collapsed, sideLiElements, headElements)
    // Keep the header toggle honest: the chord just changed the tree, so the
    // button must describe the new state rather than the stale one.
    sideAllCollapsed = collapsed
    updateSideFoldBtn()
  } else {
    setAllSectionsCollapsed(collapsed, headElements)
  }
}

let allCollapsed = false
foldAllBtn.addEventListener('click', () => {
  allCollapsed = !allCollapsed
  foldAll(allCollapsed)
})

/**
 * Two controls, right-aligned: a find toggle and a fold-all toggle.
 *
 * The header used to carry the document path, but the editor's own breadcrumb
 * sits directly above the preview and already says which file this is, so the
 * row was a duplicate spending vertical space the outline wanted.
 *
 * Folding is ONE toggle rather than a separate collapse and expand pair. The
 * pair was ambiguous - neither button showed the current state, so with a
 * partly-folded tree it was unclear which one would act. A single toggle
 * always states what the next press does.
 */
let sideAllCollapsed = false

/**
 * Show or hide the outline's find box.
 *
 * The widget is created persistent - "close" clears the query rather than
 * hiding - because it used to be permanently on screen. Visibility is now
 * this button's business, so hiding is done here and closing is left to mean
 * what it means everywhere else: drop the search.
 */
const sideFindBtn = el('button', className.SIDE_HEADER_BTN, {
  type: 'button',
})

let sideFindVisible = false

function setSideFindVisible(visible: boolean): void {
  sideFindVisible = visible
  sideFind.element.hidden = !visible
  sideFindBtn.setAttribute('aria-expanded', String(visible))
  sideFindBtn.setAttribute('aria-pressed', String(visible))
  // A toggle that stays pressed needs to LOOK pressed: with the panel open the
  // button is the only thing tying the box below it to the magnifier above.
  sideFindBtn.classList.toggle(className.SIDE_HEADER_BTN_ACTIVE, visible)
  const label = visible ? 'Hide find in outline' : 'Find in outline'
  sideFindBtn.title = label
  sideFindBtn.setAttribute('aria-label', label)
  if (visible) {
    sideFind.open()
  } else {
    // Clear the query too: a hidden filter still hiding rows would be a
    // mystery with no visible cause.
    sideFind.close()
  }
}

const sideFindIcon = svg(SEARCH_ICON)
if (sideFindIcon) {
  sideFindBtn.append(sideFindIcon)
}

sideFindBtn.addEventListener('click', () => {
  setSideFindVisible(!sideFindVisible)
})

const sideFoldBtn = el('button', className.SIDE_HEADER_BTN, {
  type: 'button',
})

function updateSideFoldBtn(): void {
  // The glyph shows the ACTION, not the state: the collapse-all tree is drawn
  // while the tree is open, and swaps to expand-all once it is folded.
  sideFoldBtn.replaceChildren()
  const glyph = svg(sideAllCollapsed ? EXPAND_ALL_ICON : COLLAPSE_ALL_ICON)
  if (glyph) {
    sideFoldBtn.append(glyph)
  }
  const label = sideAllCollapsed
    ? 'Expand all headings'
    : 'Collapse all headings'
  sideFoldBtn.title = label
  sideFoldBtn.setAttribute('aria-label', `${label} in the outline`)
  sideFoldBtn.setAttribute('aria-pressed', String(sideAllCollapsed))
}

sideFoldBtn.addEventListener('click', () => {
  sideAllCollapsed = !sideAllCollapsed
  setAllSideCollapsed(sideAllCollapsed, sideLiElements, headElements)
  updateSideFoldBtn()
})

updateSideFoldBtn()

const sideActions = el('div', className.SIDE_ACTIONS)
sideActions.append(sideFindBtn, sideFoldBtn)
sideHeader.append(sideActions)

setSideFindVisible(false)

/**
 * Ctrl+K is a prefix: VS Code's fold commands are two-stroke chords
 * (Ctrl+K Ctrl+0, Ctrl+K Ctrl+J). We latch after Ctrl+K and consume the next
 * key, timing out so a stray Ctrl+K does not swallow later input.
 */
let chordPending = false
let chordTimer: number | undefined

function beginChord(): void {
  chordPending = true
  window.clearTimeout(chordTimer)
  chordTimer = window.setTimeout(() => {
    chordPending = false
  }, 2000)
}

function endChord(): void {
  chordPending = false
  window.clearTimeout(chordTimer)
}

document.addEventListener(
  'keydown',
  event => {
    const mod = event.ctrlKey || event.metaKey

    if (chordPending) {
      // Second stroke of a Ctrl+K chord.
      if (mod && (event.key === '0' || event.code === 'Digit0')) {
        event.preventDefault()
        endChord()
        allCollapsed = true
        foldAll(true)
        return
      }
      if (mod && (event.key === 'j' || event.key === 'J')) {
        event.preventDefault()
        endChord()
        allCollapsed = false
        foldAll(false)
        return
      }
      endChord()
    }

    if (mod && (event.key === 'k' || event.key === 'K')) {
      event.preventDefault()
      beginChord()
      return
    }

    if (mod && (event.key === 'f' || event.key === 'F')) {
      event.preventDefault()
      if (focusedPane === 'side') {
        // The outline's box is hidden by default now, so opening it is a
        // matter of revealing it - `open()` alone would focus nothing.
        setSideFindVisible(true)
      } else {
        activeFind().open()
      }
      return
    }

    // Ctrl+J on its own also expands all, since the user asked for it as an
    // alternative to the chord.
    if (mod && (event.key === 'j' || event.key === 'J')) {
      event.preventDefault()
      allCollapsed = false
      foldAll(false)
      return
    }

    if (event.key === 'Escape') {
      // The lightbox handler below claims Escape first when it is open.
      if (isImageViewerOpen()) {
        return
      }
      if (isDiagramViewerOpen()) {
        event.preventDefault()
        closeDiagramViewer()
        return
      }
      if (focusedPane === 'side') {
        // The outline widget is persistent, so `isOpen()` is always true;
        // dismissing it means hiding it, which is this flag's business.
        if (sideFindVisible) {
          event.preventDefault()
          setSideFindVisible(false)
        }
        return
      }
      if (activeFind().isOpen()) {
        event.preventDefault()
        activeFind().close()
      }
    }
  },
  // Capture, so the fold/find chords win before the overlay-fold handler that
  // listens for a bare Escape.
  true,
)

/* -------------------------------------------------------------------------- */
/* Sidebar (TOC)                                                               */
/* -------------------------------------------------------------------------- */

side.addEventListener('mouseenter', () => {
  isSideHover = true
})
side.addEventListener('mouseleave', () => {
  isSideHover = false
})

/** Collect headings in document order, as the source's `getHeads` did. */
function getHeads(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'),
  )
}

/**
 * Build the TOC and inject heading ids + head anchors.
 *
 * Divergence 3: the host sends bare headings, so the id and the `#` anchor are
 * created here with the shared `getDecodeContent`, keeping slugs identical on
 * both sides of the wire.
 *
 * Divergence 6: the row markup follows VS Code's explorer rather than the
 * source's plain indented links. Each item is
 *
 *     <li><a class="…side-row"><span indent><span twistie><span label></a></li>
 *
 * The row is the full-width band that paints hover and selection; indentation
 * is a spacer element, NOT padding on the label, because padding would leave
 * the band starting mid-pane and the highlight would not reach the left edge
 * the way the explorer's does. Every heading gets a twistie slot - a spacer
 * when it has no children - so labels line up in a column regardless of depth.
 */
function renderSide(): void {
  const idCache: IdCache = Object.create(null) as IdCache
  headElements = getHeads(content)
  anchorAliases = new Map()
  sideLiElements = []
  targetIndex = null

  const fragment = document.createDocumentFragment()

  for (const head of headElements) {
    const text = String(head.textContent).trim()
    const slug = getDecodeContent(text, idCache)

    head.setAttribute('id', slug)
    // First writer wins, mirroring how a browser resolves a duplicate id: an
    // alias must never steal a heading from the real id that equals it.
    for (const alias of [decodeURIComponent(slug), githubSlug(text)]) {
      if (alias && !anchorAliases.has(alias)) {
        anchorAliases.set(alias, head)
      }
    }

    const headAnchor = el('a', className.HEAD_ANCHOR, {
      href: `#${slug}`,
      'aria-label': `Permalink to ${text}`,
    })
    headAnchor.textContent = '#'
    head.insertBefore(headAnchor, head.firstChild)

    const level = headingLevel(head)

    const row = el('a', className.SIDE_ROW, { href: `#${slug}`, title: text })

    // 8px per level, matching the explorer's indent step. Level 1 sits flush.
    const indent = el('span', className.SIDE_INDENT)
    indent.style.width = `${(level - 1) * 8}px`

    const label = el('span', className.SIDE_LABEL)
    label.textContent = text

    row.append(indent, label)

    const li = el('li', `${className.MD_SIDE}-${head.tagName.toLowerCase()}`)
    li.append(row)
    fragment.append(li)
    sideLiElements.push(li)
  }

  side.replaceChildren(fragment)

  if (headElements.length === 0) {
    const empty = el('li', 'markdown-lens__side-empty')
    empty.textContent = 'No headings'
    side.append(empty)
  }

  // Folding structure is rebuilt with the TOC, since both are derived from the
  // same heading list and any stale toggle would point at a detached node.
  buildSideTree(sideLiElements, headElements)
  buildBodyFolds(headElements)

  // Highlights from a previous render refer to nodes that no longer exist.
  sideFind.refresh()
  bodyFind.refresh()

  // The source deferred the first scroll-spy pass so layout could settle.
  setTimeout(onScroll, 0)
}

/**
 * Scroll-spy. The source's algorithm, verbatim in shape: walk the headings and
 * stop at the first whose *next* heading starts below the current scroll
 * offset.
 *
 * Divergence 1 applies twice here - the offset is read from the container
 * rather than `document.documentElement`, and heading positions are measured
 * with `offsetTop` relative to that container's content box.
 */
function onScroll(): void {
  const scrollTop = scrollContainer.scrollTop

  goTopBtn.hidden = scrollTop < GO_TOP_THRESHOLD

  headElements.some((_, index) => {
    let sectionHeight = SECTION_OFFSET
    const next = headElements[index + 1]
    if (next) {
      sectionHeight += offsetWithinContainer(next)
    }

    const hit = sectionHeight <= 0 || sectionHeight > scrollTop

    if (hit && targetIndex !== index) {
      const previous =
        targetIndex === null ? undefined : sideLiElements[targetIndex]
      previous?.classList.remove(className.MD_SIDE_ACTIVE)

      targetIndex = index
      const active = sideLiElements[index]
      if (active) {
        active.classList.add(className.MD_SIDE_ACTIVE)
        // Suppressed while the pointer is over the sidebar, so scroll-spy does
        // not yank the list out from under the user's cursor.
        if (!isSideHover) {
          active.scrollIntoView({ block: 'nearest' })
        }
      }
    }

    return hit
  })

  reportScrollPosition()
  persistState()
}

/** Distance from the top of the scroll container's content to an element. */
function offsetWithinContainer(element: HTMLElement): number {
  let offset = 0
  let node: HTMLElement | null = element
  while (node && node !== scrollContainer) {
    offset += node.offsetTop
    node = node.offsetParent as HTMLElement | null
  }
  return offset
}

scrollContainer.addEventListener(
  'scroll',
  throttle(onScroll, SCROLL_THROTTLE_MS),
)

/* -------------------------------------------------------------------------- */
/* Scroll sync                                                                 */
/* -------------------------------------------------------------------------- */

/** Mark the next stretch of scroll events as self-inflicted. */
function beginProgrammaticScroll(duration = 400): void {
  programmaticScrollUntil = Date.now() + duration
}

function isProgrammaticScroll(): boolean {
  return Date.now() < programmaticScrollUntil
}

/** Elements carrying a `data-line` stamp, in document order. */
function lineElements(): HTMLElement[] {
  return Array.from(
    content.querySelectorAll<HTMLElement>(`[${SOURCE_LINE_ATTR}]`),
  )
}

/**
 * Tell the host which source line is at the top of the viewport.
 *
 * Feedback-loop guard: skipped entirely while a programmatic scroll is in
 * flight, and deduplicated on the line number, so a host `scrollToLine` cannot
 * bounce straight back as a `revealLine`.
 */
function reportScrollPosition(): void {
  if (!settings?.scrollSync || isRaw || isProgrammaticScroll()) {
    return
  }

  const scrollTop = scrollContainer.scrollTop
  const elements = lineElements()
  if (elements.length === 0) {
    return
  }

  let line: number | null = null
  for (const element of elements) {
    if (offsetWithinContainer(element) - 8 > scrollTop) {
      break
    }
    const value = element.getAttribute(SOURCE_LINE_ATTR)
    if (value !== null) {
      line = Number.parseInt(value, 10)
    }
  }

  if (line === null || Number.isNaN(line) || line === lastRevealedLine) {
    return
  }

  lastRevealedLine = line
  post({ type: 'revealLine', line })
}

/** Host asked us to show a source line: find its element and scroll to it. */
function scrollToLine(line: number): void {
  if (!settings?.scrollSync || isRaw) {
    return
  }

  const elements = lineElements()
  if (elements.length === 0) {
    return
  }

  let target: HTMLElement | null = null
  for (const element of elements) {
    const value = element.getAttribute(SOURCE_LINE_ATTR)
    if (value === null) {
      continue
    }
    const elementLine = Number.parseInt(value, 10)
    if (Number.isNaN(elementLine)) {
      continue
    }
    if (elementLine <= line) {
      target = element
    } else {
      break
    }
  }

  if (!target) {
    return
  }

  // Guard before scrolling, not after: the scroll event fires asynchronously.
  lastRevealedLine = line
  beginProgrammaticScroll()
  scrollContainer.scrollTo({ top: offsetWithinContainer(target) })
}

/* -------------------------------------------------------------------------- */
/* Sidebar resizing                                                            */
/* -------------------------------------------------------------------------- */

/**
 * The outline's width is a single custom property: the pane's `width`, the
 * document's `left` offset and the collapse transform all read `--side-width`,
 * so moving the handle writes exactly one value and everything follows.
 *
 * The bounds are not cosmetic. Below the minimum the header's two buttons stop
 * fitting beside each other; above the maximum a wide outline can crowd the
 * document off a narrow window entirely, and there is no way back except the
 * collapse toggle.
 */
const SIDE_MIN = 180
const SIDE_MAX = 640
const SIDE_DEFAULT = 260
/** Keyboard nudge per arrow press; Shift multiplies it. */
const SIDE_STEP = 16

let sideWidth = SIDE_DEFAULT

function applySideWidth(next: number): void {
  // Never let the outline take more than half a narrow window, even if a
  // persisted width from a wider one says otherwise.
  const ceiling = Math.min(SIDE_MAX, Math.max(SIDE_MIN, window.innerWidth / 2))
  sideWidth = Math.round(Math.min(ceiling, Math.max(SIDE_MIN, next)))
  document.documentElement.style.setProperty('--side-width', `${sideWidth}px`)
  sideResizer.setAttribute('aria-valuenow', String(sideWidth))
  sideResizer.setAttribute('aria-valuemin', String(SIDE_MIN))
  sideResizer.setAttribute('aria-valuemax', String(Math.round(ceiling)))
  sideResizer.title = `Outline width: ${sideWidth}px (double-click to reset)`
}

/**
 * Pointer capture rather than window-level listeners: the pointer routinely
 * leaves the 6px handle mid-drag, and capture keeps the events coming without
 * a teardown path that can leak a listener if the drag ends off-window.
 */
sideResizer.addEventListener('pointerdown', event => {
  if (event.button !== 0) {
    return
  }
  event.preventDefault()
  sideResizer.setPointerCapture(event.pointerId)
  // Kills text selection and hover flicker across the whole document while the
  // pointer is down, which a cursor on the handle alone cannot do.
  document.body.classList.add(className.RESIZING)

  const startX = event.clientX
  const startWidth = sideWidth

  const onMove = (move: PointerEvent): void => {
    applySideWidth(startWidth + (move.clientX - startX))
  }

  const onUp = (): void => {
    sideResizer.removeEventListener('pointermove', onMove)
    sideResizer.removeEventListener('pointerup', onUp)
    sideResizer.removeEventListener('pointercancel', onUp)
    document.body.classList.remove(className.RESIZING)
    persistState()
  }

  sideResizer.addEventListener('pointermove', onMove)
  sideResizer.addEventListener('pointerup', onUp)
  sideResizer.addEventListener('pointercancel', onUp)
})

/* Double-click resets, the same gesture that resets a column in the explorer. */
sideResizer.addEventListener('dblclick', () => {
  applySideWidth(SIDE_DEFAULT)
  persistState()
})

sideResizer.addEventListener('keydown', event => {
  const step = event.shiftKey ? SIDE_STEP * 4 : SIDE_STEP
  if (event.key === 'ArrowLeft') {
    applySideWidth(sideWidth - step)
  } else if (event.key === 'ArrowRight') {
    applySideWidth(sideWidth + step)
  } else if (event.key === 'Home') {
    applySideWidth(SIDE_MIN)
  } else if (event.key === 'End') {
    applySideWidth(SIDE_MAX)
  } else {
    return
  }
  event.preventDefault()
  persistState()
})

/* A window that shrank can invalidate the stored width; re-clamp it. */
window.addEventListener('resize', () => {
  applySideWidth(sideWidth)
})

applySideWidth(SIDE_DEFAULT)

/* -------------------------------------------------------------------------- */
/* State persistence                                                           */
/* -------------------------------------------------------------------------- */

function persistState(): void {
  vscodeApi.setState({
    scrollTop: scrollContainer.scrollTop,
    raw: isRaw,
    // A null override means the host setting is still in charge; only a real
    // user choice is worth persisting.
    ...(fullWidthOverride === null ? {} : { fullWidth: fullWidthOverride }),
    fontSize,
    sideWidth,
  })
}

function restoreState(): void {
  const state = vscodeApi.getState()
  if (!state) {
    return
  }
  if (state.raw) {
    setRaw(true)
  }
  if (typeof state.fontSize === 'number') {
    applyFontSize(state.fontSize)
  }
  if (typeof state.sideWidth === 'number') {
    applySideWidth(state.sideWidth)
  }
  if (typeof state.fullWidth === 'boolean') {
    fullWidthOverride = state.fullWidth
    applyWidth(state.fullWidth)
  }
  if (typeof state.scrollTop === 'number' && state.scrollTop > 0) {
    beginProgrammaticScroll()
    scrollContainer.scrollTop = state.scrollTop
  }
}

/* -------------------------------------------------------------------------- */
/* Toolbar behaviour                                                           */
/* -------------------------------------------------------------------------- */

goTopBtn.addEventListener('click', () => {
  beginProgrammaticScroll(800)
  scrollContainer.scrollTo({ top: 0, behavior: 'smooth' })
})

rawToggleBtn.addEventListener('click', () => {
  setRaw(!isRaw)
})

openSourceBtn.addEventListener('click', () => {
  post({ type: 'openSource' })
})

/** Swap between the rendered article and the original Markdown source. */
function setRaw(value: boolean): void {
  isRaw = value
  content.hidden = value
  rawView.hidden = !value
  rawView.textContent = value ? sourceText : ''
  rawToggleBtn.setAttribute('aria-pressed', String(value))
  persistState()
}

sideExpandBtn.addEventListener('click', () => {
  onToggleSide()
})

/**
 * Sidebar toggle, ported from the source's `onToggleSide`.
 *
 * Narrow viewports get an overlay that folds again on the next outside click,
 * Escape or resize. The `setTimeout(..., 0)` is the source's and is load
 * bearing: without it the click that opened the sidebar would immediately be
 * caught by the capture-phase listener that closes it.
 */
function onToggleSide(): void {
  if (window.innerWidth <= NARROW_BREAKPOINT) {
    const expanded = document.body.classList.toggle(className.SIDE_EXPANDED)
    removeFoldListeners()
    if (expanded) {
      setTimeout(() => {
        body.addEventListener('click', foldSide, { capture: true, once: true })
        window.addEventListener('resize', foldSide, { once: true })
        document.addEventListener('keydown', foldSide, { once: true })
      }, 0)
    }
  } else {
    document.body.classList.toggle(className.SIDE_COLLAPSED)
  }
}

function removeFoldListeners(): void {
  body.removeEventListener('click', foldSide, true)
  window.removeEventListener('resize', foldSide)
  document.removeEventListener('keydown', foldSide)
}

function foldSide(event: Event): boolean {
  if (event.type === 'keydown' && (event as KeyboardEvent).code !== 'Escape') {
    // Not Escape: re-arm, because the listener was registered with `once`.
    document.addEventListener('keydown', foldSide, { once: true })
    return false
  }

  document.body.classList.remove(className.SIDE_EXPANDED)
  removeFoldListeners()
  event.stopPropagation()
  event.preventDefault()
  return false
}

/* -------------------------------------------------------------------------- */
/* Width + font size                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Content width.
 *
 * `centered` already existed as a host setting (a max-width reading column).
 * The button drives that same class, so the two agree rather than fighting:
 * "full width" is simply the absence of the constraint.
 *
 * `null` means "no local override yet" - the host's setting still wins. Once
 * the user presses the button the local choice takes over for the session, the
 * same precedence `hideSidebar` already uses for the sidebar.
 */
let fullWidthOverride: boolean | null = null

function isFullWidth(): boolean {
  return !content.classList.contains('centered')
}

function applyWidth(full: boolean): void {
  content.classList.toggle('centered', !full)
  widthBtn.setAttribute('aria-pressed', String(full))
  widthBtn.title = full ? 'Use reading column' : 'Toggle full width'
  persistState()
}

widthBtn.addEventListener('click', () => {
  fullWidthOverride = !isFullWidth()
  applyWidth(fullWidthOverride)
})

/**
 * Font size.
 *
 * Scales the article only - not the outline or the toolbar - so the chrome
 * stays at the theme's size while prose zooms, which is what the editor's own
 * font-size setting does. Applied as a CSS variable the content rule consumes
 * rather than an inline style, so it survives a re-render replacing innerHTML.
 */
const FONT_MIN = 10
const FONT_MAX = 32
const FONT_DEFAULT = 14

let fontSize = FONT_DEFAULT

const fontPanel = el('div', className.FONT_PANEL, { role: 'group' })
fontPanel.setAttribute('aria-label', 'Font size')
fontPanel.hidden = true

const fontSlider = el('input', className.FONT_SLIDER, {
  type: 'range',
  min: String(FONT_MIN),
  max: String(FONT_MAX),
  step: '1',
  'aria-label': 'Font size in pixels',
})

const fontValue = el('span', className.FONT_VALUE)

const fontReset = el('button', className.FONT_RESET, {
  type: 'button',
  title: 'Reset to default',
})
fontReset.textContent = 'Reset'

fontPanel.append(fontSlider, fontValue, fontReset)
root.append(fontPanel)

function applyFontSize(next: number): void {
  fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(next)))
  content.style.setProperty('--content-font-size', `${fontSize}px`)
  rawView.style.setProperty('--content-font-size', `${fontSize}px`)
  fontSlider.value = String(fontSize)
  fontValue.textContent = `${fontSize}px`
  persistState()
}

function setFontPanelOpen(open: boolean): void {
  fontPanel.hidden = !open
  fontSizeBtn.setAttribute('aria-expanded', String(open))
  if (open) {
    fontSlider.focus()
  }
}

fontSizeBtn.addEventListener('click', event => {
  event.stopPropagation()
  setFontPanelOpen(fontPanel.hidden)
})

fontSlider.addEventListener('input', () => {
  applyFontSize(Number(fontSlider.value))
})

fontReset.addEventListener('click', () => {
  applyFontSize(FONT_DEFAULT)
})

/* Clicking away dismisses the panel, as a popover should. */
document.addEventListener('click', event => {
  if (fontPanel.hidden) {
    return
  }
  const target = event.target as Node | null
  if (target && !fontPanel.contains(target) && target !== fontSizeBtn) {
    setFontPanelOpen(false)
  }
})

/* -------------------------------------------------------------------------- */
/* Content interactions                                                        */
/* -------------------------------------------------------------------------- */

/**
 * One delegated capture-phase click handler, mirroring the source's single
 * `click` event bus: copy buttons, links and images all dispatch from here.
 */
scrollContainer.addEventListener(
  'click',
  event => {
    const target = event.target as HTMLElement | null
    if (!target) {
      return
    }

    const copyBtn = target.closest<HTMLElement>(`.${className.COPY_BTN}`)
    if (copyBtn) {
      event.preventDefault()
      handleCopy(copyBtn)
      return
    }

    const anchor = target.closest<HTMLAnchorElement>('a[href]')
    if (anchor) {
      handleLink(event, anchor)
      return
    }

    if (handleDiagramClick(target)) {
      event.preventDefault()
      return
    }

    if (handleImageClick(target)) {
      event.preventDefault()
    }
  },
  true,
)

/**
 * Copy a code block.
 *
 * Divergence: the copy goes through the host's `copy` message rather than
 * `navigator.clipboard`. The clipboard API needs a secure context plus
 * permission and is unreliable in a webview, whereas the host has
 * `vscode.env.clipboard` and the message is already part of the contract.
 */
function handleCopy(button: HTMLElement): void {
  if (button.classList.contains('copied')) {
    return
  }

  const pre = button.parentElement
  const code = pre?.querySelector('code.hljs') ?? pre?.querySelector('code')
  const text = code?.textContent
  if (!text) {
    return
  }

  post({ type: 'copy', text })

  // The 'copied' class swaps in a tick icon, which is invisible to a screen
  // reader: both icons are aria-hidden and the accessible name never changes,
  // so the only confirmation the copy worked is visual. Update the label too,
  // and restore it when the icon reverts.
  button.classList.add('copied')
  button.setAttribute('aria-label', 'Copied')
  setTimeout(() => {
    button.classList.remove('copied')
    button.setAttribute('aria-label', 'Copy code')
  }, COPIED_DURATION_MS)
}

/**
 * Links never navigate the webview. In-page anchors scroll locally; everything
 * else is handed to the host, which decides between an external open and a
 * nested preview.
 */
function handleLink(event: Event, anchor: HTMLAnchorElement): void {
  event.preventDefault()
  event.stopPropagation()

  // `getAttribute` rather than `.href`: the latter is resolved against the
  // webview's own origin, which would turn `./notes.md` into a vscode-webview
  // URL the host cannot map back to a file.
  const href = anchor.getAttribute('href')
  if (!href) {
    return
  }

  if (href.startsWith('#')) {
    // The raw fragment, NOT a decoded one: heading ids are themselves
    // percent-encoded, so decoding first would turn `#caf%C3%A9` into `café`
    // and miss the very heading that link was generated for. `resolveAnchor`
    // tries the decoded spelling too, from the other direction.
    scrollToAnchor(href.slice(1))
    return
  }

  post({ type: 'openLink', href })
}

/**
 * Find the element an in-page fragment refers to.
 *
 * Three spellings of the same anchor have to land on the same heading:
 *
 * - the id this preview assigns, `encodeURIComponent`d (`caf%C3%A9`)
 * - that id decoded, which is what a browser address bar and most editors show
 * - GitHub's slug, which is what a hand-written TOC inside the document uses
 *   (`#extension-hub--cgitdwkextension-hub` for a heading full of backticks,
 *   em dashes and backslashes)
 *
 * Real ids are consulted before aliases so an explicit `<a id>` or a heading
 * whose own id matches always wins over another heading's alternative
 * spelling.
 */
function resolveAnchor(fragment: string): HTMLElement | undefined {
  let decoded = fragment
  try {
    decoded = decodeURIComponent(fragment)
  } catch {
    // Malformed escape such as `%zz` - fall back to the raw spelling.
  }

  for (const candidate of [fragment, decoded]) {
    const head = headElements.find(h => h.getAttribute('id') === candidate)
    if (head) {
      return head
    }
    const byId = content.querySelector<HTMLElement>(
      `[id="${CSS.escape(candidate)}"]`,
    )
    if (byId) {
      return byId
    }
  }

  return anchorAliases.get(fragment) ?? anchorAliases.get(decoded)
}

/** Scroll to a heading id within the preview. */
function scrollToAnchor(id: string): void {
  if (!id) {
    return
  }

  const target = resolveAnchor(id)

  if (!target) {
    return
  }

  beginProgrammaticScroll(800)
  scrollContainer.scrollTo({
    top: offsetWithinContainer(target),
    behavior: 'smooth',
  })

  target.classList.remove(className.FLASH)
  // Force a reflow so the animation restarts on a repeated anchor click.
  void target.offsetWidth
  target.classList.add(className.FLASH)
}

/* Escape closes the lightbox before anything else claims the key. */
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && isImageViewerOpen()) {
    event.preventDefault()
    event.stopPropagation()
    closeImageViewer()
  }
})

/* -------------------------------------------------------------------------- */
/* Settings + theme                                                            */
/* -------------------------------------------------------------------------- */

function applySettings(next: PreviewSettings, isFirstUpdate: boolean): void {
  content.classList.toggle('centered', next.centered)

  // Only the initial update honours `hideSidebar`; afterwards the user's
  // in-preview toggle owns the sidebar state and must not be overridden by an
  // unrelated settings change.
  if (isFirstUpdate) {
    document.body.classList.toggle(className.SIDE_COLLAPSED, next.hideSidebar)
  }

  settings = next
}

function applyTheme(next: PreviewTheme): void {
  const changed = theme !== next
  theme = next
  document.documentElement.dataset.theme = next

  // Ported from `renderContentByTheme`: mermaid bakes theme colours into its
  // SVG output, so a theme change requires a forced re-render. The source
  // re-ran the whole markdown pipeline; only the diagrams need it here.
  if (changed && settings?.enabledPlugins.includes('Mermaid')) {
    void renderMermaid(content, next, true)
  }
}

/* -------------------------------------------------------------------------- */
/* Host messages                                                               */
/* -------------------------------------------------------------------------- */

let firstUpdate = true

/**
 * The `version` of the most recent `update` message.
 *
 * Diagram rendering is asynchronous - it dynamically imports mermaid and
 * @viz-js/viz and then instantiates a WASM module - so a burst of edits can put
 * two renders in flight at once. The host already stamps every update with a
 * monotonic version for exactly this purpose; this is the field that reads it.
 * Without the check, a slow first render finishes after `content.innerHTML` has
 * been replaced and writes its SVGs into nodes that are no longer in the
 * document, leaving the visible diagrams stale.
 */
let latestVersion = 0

function handleUpdate(
  html: string,
  markdown: string,
  next: PreviewSettings,
  nextTheme: PreviewTheme,
  version: number,
): void {
  latestVersion = version
  const previousScrollTop = scrollContainer.scrollTop

  content.innerHTML = html
  sourceText = markdown

  applySettings(next, firstUpdate)
  theme = nextTheme
  document.documentElement.dataset.theme = nextTheme

  renderSide()
  // Re-checked after the await: by then a newer update may have replaced the
  // DOM these diagrams were rendered for.
  void renderDiagrams(content, nextTheme).then(() => {
    if (version !== latestVersion) {
      return
    }
    onScroll()
  })

  if (isRaw) {
    rawView.textContent = sourceText
  }

  if (firstUpdate) {
    firstUpdate = false
    restoreState()
  } else {
    // A live re-render must not jump the reader back to the top.
    beginProgrammaticScroll(200)
    scrollContainer.scrollTop = previousScrollTop
  }

  onScroll()
}

window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data as HostToWebviewMessage
  if (!message || typeof message.type !== 'string') {
    return
  }

  switch (message.type) {
    case 'update':
      handleUpdate(
        message.html,
        message.markdown,
        message.settings,
        message.theme,
        message.version,
      )
      break

    case 'scrollToLine':
      scrollToLine(message.line)
      break

    case 'command':
      handleCommand(message.name)
      break
  }
})

function handleCommand(
  name: 'toggleSide' | 'toggleCentered' | 'toggleTheme',
): void {
  switch (name) {
    case 'toggleSide':
      onToggleSide()
      break

    case 'toggleCentered':
      content.classList.toggle('centered')
      break

    case 'toggleTheme':
      // The host owns the theme setting; toggling locally keeps the preview
      // responsive, and the next `update` re-asserts the authoritative value.
      applyTheme(theme === 'dark' ? 'light' : 'dark')
      break
  }
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                        */
/* -------------------------------------------------------------------------- */

post({ type: 'ready' })
