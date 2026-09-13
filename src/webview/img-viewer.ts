/**
 * Image lightbox, ported from md-reader's src/plugins/img-viewer.ts.
 *
 * The transition is a FLIP: the cloned image starts at the on-page image's
 * exact box ("first position"), then transitions to a centered, contained box
 * ("last position"). Closing runs the same maths in reverse. The position
 * arithmetic is the source's, unchanged.
 *
 * Webview divergence: the source measured against `document.documentElement`
 * and its scroll offsets. Here the document does not scroll - a container does
 * - so the first position is computed from `getBoundingClientRect()`, which is
 * already viewport-relative and therefore correct for a `position: fixed`
 * modal regardless of which element owns the scrollbar.
 */
import className from './class-name'
import { debounce, el } from './dom'

interface Position {
  width: number
  height: number
  x: number
  y: number
}

let sourceImage: HTMLImageElement | null = null
let modal: HTMLElement | null = null
let clonedImage: HTMLImageElement | null = null

const debounceSetLastPosition = debounce(() => {
  if (sourceImage && clonedImage) {
    setPosition(
      clonedImage,
      calcLastPosition(sourceImage.naturalWidth, sourceImage.naturalHeight),
    )
  }
}, 100)

function setPosition(element: HTMLImageElement, position: Position): void {
  Object.assign(element.style, {
    width: `${position.width}px`,
    height: `${position.height}px`,
    transform: `translate(${position.x}px, ${position.y}px)`,
  })
}

/**
 * The image's current on-screen box. Viewport-relative, so it lines up with the
 * fixed-position modal without any scroll bookkeeping.
 */
function calcFirstPosition(element: HTMLImageElement): Position {
  const rect = element.getBoundingClientRect()
  return {
    width: rect.width,
    height: rect.height,
    x: rect.left,
    y: rect.top,
  }
}

/** Centered box, scaled down to fit the viewport but never scaled up. */
function calcLastPosition(width: number, height: number): Position {
  const rate = width / height
  const screenWidth = window.innerWidth
  const screenHeight = window.innerHeight

  let lastWidth = width
  let lastHeight = height
  if (lastWidth > screenWidth || lastHeight > screenHeight) {
    lastWidth = screenWidth
    lastHeight = lastWidth / rate
    if (lastHeight > screenHeight) {
      lastHeight = screenHeight
      lastWidth = lastHeight * rate
    }
  }

  return {
    width: lastWidth,
    height: lastHeight,
    x: (screenWidth - lastWidth) / 2,
    y: (screenHeight - lastHeight) / 2,
  }
}

/** True while the lightbox is open, so Escape handling can be prioritised. */
export function isImageViewerOpen(): boolean {
  return modal !== null && modal.classList.contains('opened')
}

/** Close the lightbox, reversing the transition. Safe to call when closed. */
export function closeImageViewer(): void {
  if (
    !modal ||
    !clonedImage ||
    !sourceImage ||
    !modal.classList.contains('opened')
  ) {
    return
  }

  const openModal = modal
  const openClone = clonedImage
  const openSource = sourceImage

  const onEnd = (): void => {
    openModal.removeEventListener('transitionend', onEnd)
    openSource.style.visibility = ''
    openModal.style.display = 'none'
    openClone.style.display = 'none'
    openClone.src = ''
    sourceImage = null
    restoreFocus()
  }
  openModal.addEventListener('transitionend', onEnd, { once: true })

  setPosition(openClone, calcFirstPosition(openSource))
  openModal.classList.remove('opened')
  window.removeEventListener('resize', debounceSetLastPosition)
}

/**
 * Whatever had focus before the lightbox opened, so it can be given focus back
 * on close. A modal that takes focus and never returns it leaves a keyboard
 * user stranded at the top of the document.
 */
let focusBeforeOpen: HTMLElement | null = null

/** Return focus to the element that had it when the lightbox opened. */
function restoreFocus(): void {
  const previous = focusBeforeOpen
  focusBeforeOpen = null
  if (previous?.isConnected) {
    previous.focus()
  }
}

/** Open the lightbox for an image element. */
export function imgViewer(element: HTMLImageElement): void {
  // Prevent the element closure - the source's comment, and its reason: the
  // module-level binding is what the resize/close handlers read.
  sourceImage = element

  focusBeforeOpen =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

  if (!modal) {
    modal = el('div', className.MODAL)
    modal.style.display = 'none'
    // Announced as a modal dialog, and focusable so focus can be moved into it
    // - without that, focus stays behind the overlay on a page the user can no
    // longer see. tabindex="-1" keeps it out of the tab order while still
    // allowing .focus().
    modal.setAttribute('role', 'dialog')
    modal.setAttribute('aria-modal', 'true')
    modal.setAttribute('aria-label', 'Image viewer. Press Escape to close.')
    modal.tabIndex = -1
    modal.addEventListener('click', event => {
      event.stopPropagation()
      event.preventDefault()
      closeImageViewer()
    })
    document.body.append(modal)
  }

  if (!clonedImage) {
    clonedImage = el('img', className.ZOOM_IMAGE)
    clonedImage.style.display = 'none'
    clonedImage.alt = ''
    modal.append(clonedImage)
  }

  const activeModal = modal
  const activeClone = clonedImage

  // First position, matching the on-page image exactly.
  setPosition(activeClone, calcFirstPosition(element))
  activeClone.src = element.src
  activeClone.alt = element.alt
  activeClone.style.display = ''

  activeModal.style.display = ''

  // Transition to the last position once the modal is painted.
  requestAnimationFrame(() => {
    setPosition(
      activeClone,
      calcLastPosition(element.naturalWidth, element.naturalHeight),
    )
    element.style.visibility = 'hidden'
    activeModal.classList.add('opened')
    // Moved after the modal is displayed: focusing a display:none element is a
    // no-op, so this must not run in the same frame as the style change.
    activeModal.focus()
  })

  window.addEventListener('resize', debounceSetLastPosition)
}

/**
 * Click handler: zoom an image unless it is inside an `<a>`, in which case the
 * link wins. Ported from the source's plugin body.
 */
export function handleImageClick(target: HTMLElement): boolean {
  if (target.tagName.toLowerCase() !== 'img') {
    return false
  }

  let parent = target.parentElement
  while (parent) {
    if (parent.tagName === 'A') {
      return false
    }
    parent = parent.parentElement
  }

  imgViewer(target as HTMLImageElement)
  return true
}
