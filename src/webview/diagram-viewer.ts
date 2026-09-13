/**
 * Zoomable popup for rendered diagrams (Mermaid and Graphviz).
 *
 * Deliberately NOT built on img-viewer.ts. That one is a FLIP transition over
 * an <img>: it measures `naturalWidth`/`naturalHeight` and swaps `src`, neither
 * of which an inline <svg> has. It also has no zoom controls, because a raster
 * image has a natural size to fit to and a diagram does not - a large graph
 * needs panning at 300% far more than it needs a fit-to-screen animation.
 *
 * The SVG is cloned rather than moved, so the document keeps its diagram and a
 * re-render cannot strand the popup holding a detached node.
 */
import className from './class-name'
import { el } from './dom'

const ZOOM_MIN = 0.25
const ZOOM_MAX = 8
const ZOOM_STEP = 1.2

let overlay: HTMLElement | null = null
let stage: HTMLElement | null = null
let zoomLabel: HTMLElement | null = null
/** The popup's close button: where focus lands when the popup opens. */
let closeButton: HTMLButtonElement | null = null

let scale = 1
let panX = 0
let panY = 0

/** Pointer drag state; null when not panning. */
let dragFrom: { x: number; y: number; panX: number; panY: number } | null = null

export function isDiagramViewerOpen(): boolean {
  return overlay !== null && !overlay.hidden
}

function applyTransform(): void {
  if (stage) {
    stage.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`
  }
  if (zoomLabel) {
    zoomLabel.textContent = `${Math.round(scale * 100)}%`
  }
}

function setScale(next: number, originX?: number, originY?: number): void {
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next))
  if (clamped === scale) {
    return
  }

  // Zoom about the cursor rather than the centre: with a large diagram,
  // centre-anchored zoom walks the point of interest off screen.
  if (originX !== undefined && originY !== undefined && overlay) {
    const rect = overlay.getBoundingClientRect()
    const cx = originX - rect.left - rect.width / 2
    const cy = originY - rect.top - rect.height / 2
    const ratio = clamped / scale
    panX = cx - (cx - panX) * ratio
    panY = cy - (cy - panY) * ratio
  }

  scale = clamped
  applyTransform()
}

function resetView(): void {
  scale = 1
  panX = 0
  panY = 0
  applyTransform()
}

export function closeDiagramViewer(): void {
  if (!overlay || overlay.hidden) {
    return
  }
  overlay.hidden = true
  stage?.replaceChildren()
  dragFrom = null

  // Hand focus back to whatever had it before the popup opened. Without this,
  // focus stays on the now-hidden close button and the next Tab starts from
  // the top of the document rather than from the diagram the user was reading.
  const previous = focusBeforeOpen
  focusBeforeOpen = null
  if (previous?.isConnected) {
    previous.focus()
  }
}

/** Focus owner from before the popup opened, restored on close. */
let focusBeforeOpen: HTMLElement | null = null

function button(label: string, title: string): HTMLButtonElement {
  const btn = el('button', className.DIAGRAM_BTN, {
    type: 'button',
    title,
    'aria-label': title,
  })
  btn.textContent = label
  return btn
}

function ensureOverlay(): { overlay: HTMLElement; stage: HTMLElement } {
  // `isConnected`, not just a null check: the cached overlay can be detached
  // if anything replaces document.body's children, and reusing a detached node
  // means opening a popup that renders nowhere.
  if (overlay && stage && overlay.isConnected) {
    return { overlay, stage }
  }

  const root = el('div', className.DIAGRAM_MODAL)
  root.hidden = true
  // Announced as a modal dialog rather than as an anonymous <div> covering the
  // page. Escape already closes it (see the key handler in main.ts).
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', 'Diagram viewer. Press Escape to close.')

  const surface = el('div', className.DIAGRAM_STAGE)

  const zoomOut = button('\u2212', 'Zoom out')
  const zoomIn = button('+', 'Zoom in')
  const reset = button('Reset', 'Reset zoom')
  const close = button('\u2715', 'Close')

  const label = el('span', className.DIAGRAM_ZOOM_LABEL)
  label.textContent = '100%'

  const toolbar = el('div', className.DIAGRAM_TOOLBAR)
  toolbar.append(zoomOut, label, zoomIn, reset, close)

  zoomOut.addEventListener('click', () => setScale(scale / ZOOM_STEP))
  zoomIn.addEventListener('click', () => setScale(scale * ZOOM_STEP))
  reset.addEventListener('click', resetView)
  close.addEventListener('click', closeDiagramViewer)

  // Clicking the backdrop closes; clicking the diagram or toolbar does not.
  root.addEventListener('mousedown', event => {
    if (event.target === root) {
      closeDiagramViewer()
    }
  })

  root.addEventListener(
    'wheel',
    event => {
      event.preventDefault()
      setScale(
        event.deltaY < 0 ? scale * ZOOM_STEP : scale / ZOOM_STEP,
        event.clientX,
        event.clientY,
      )
    },
    { passive: false },
  )

  surface.addEventListener('mousedown', event => {
    event.preventDefault()
    dragFrom = { x: event.clientX, y: event.clientY, panX, panY }
    surface.classList.add(className.DIAGRAM_DRAGGING)
  })

  window.addEventListener('mousemove', event => {
    if (!dragFrom) {
      return
    }
    panX = dragFrom.panX + (event.clientX - dragFrom.x)
    panY = dragFrom.panY + (event.clientY - dragFrom.y)
    applyTransform()
  })

  window.addEventListener('mouseup', () => {
    dragFrom = null
    surface.classList.remove(className.DIAGRAM_DRAGGING)
  })

  root.append(toolbar, surface)
  document.body.append(root)

  overlay = root
  stage = surface
  zoomLabel = label
  closeButton = close
  return { overlay: root, stage: surface }
}

/** Open the popup showing a copy of `svg`. */
export function openDiagramViewer(svgElement: SVGElement): void {
  focusBeforeOpen =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

  const { overlay: root, stage: surface } = ensureOverlay()

  // A copy, so a re-render replacing the document's diagram cannot leave the
  // popup displaying a node that is no longer in the tree.
  const copy = svgElement.cloneNode(true) as SVGElement
  // Mermaid sizes its output to the container it rendered into; the popup wants
  // it to fill the available space instead.
  copy.removeAttribute('width')
  copy.removeAttribute('height')
  copy.style.width = '100%'
  copy.style.height = '100%'

  surface.replaceChildren(copy)
  resetView()
  root.hidden = false
  // After unhiding: focus on a hidden element is a no-op. The close button is
  // the safe landing spot - it is the control a keyboard user most likely
  // wants, and it keeps focus inside the dialog.
  closeButton?.focus()
}

/**
 * Click handler for the content area: open the popup when a rendered diagram
 * is clicked.
 *
 * Only *rendered* diagrams qualify - a pending or errored block still shows its
 * source text, and zooming a stack trace helps nobody.
 */
export function handleDiagramClick(target: HTMLElement): boolean {
  const block = target.closest<HTMLElement>(
    `.${className.PREFIX}mermaid, .${className.PREFIX}graphviz`,
  )
  if (!block) {
    return false
  }

  const rendered = block.querySelector('svg')
  if (!rendered) {
    return false
  }

  openDiagramViewer(rendered)
  return true
}
