/**
 * @vitest-environment jsdom
 *
 * The popup shows a CLONE of the document's diagram. That is the load-bearing
 * property: a live re-render replaces the article's innerHTML, and a popup
 * holding the original node would be left displaying something detached from
 * the document.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import className, {
  GRAPHVIZ_CLASS,
  MERMAID_CLASS,
} from '../src/webview/class-name'
import {
  closeDiagramViewer,
  handleDiagramClick,
  isDiagramViewerOpen,
  openDiagramViewer,
} from '../src/webview/diagram-viewer'

function mermaidBlock(status?: string): HTMLElement {
  const pre = document.createElement('pre')
  pre.classList.add(MERMAID_CLASS)
  if (status) {
    pre.setAttribute('data-mermaid-status', status)
  }
  return pre
}

function withSvg(pre: HTMLElement): HTMLElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('width', '400')
  svg.setAttribute('height', '300')
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  svg.append(rect)
  pre.append(svg)
  return pre
}

function overlay(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.${className.DIAGRAM_MODAL}`)
}

function stage(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.${className.DIAGRAM_STAGE}`)
}

beforeEach(() => {
  closeDiagramViewer()
  document.body.replaceChildren()
})

describe('opening', () => {
  it('opens on a click anywhere in a rendered diagram', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    expect(
      handleDiagramClick(pre.querySelector('rect') as unknown as HTMLElement),
    ).toBe(true)
    expect(isDiagramViewerOpen()).toBe(true)
  })

  it('ignores a diagram that has not rendered yet', () => {
    // A pending block still shows its source text; zooming that helps nobody.
    const pre = mermaidBlock('pending')
    pre.textContent = 'graph TD; A-->B'
    document.body.append(pre)
    expect(handleDiagramClick(pre)).toBe(false)
    expect(isDiagramViewerOpen()).toBe(false)
  })

  it('ignores clicks outside any diagram', () => {
    const p = document.createElement('p')
    p.textContent = 'text'
    document.body.append(p)
    expect(handleDiagramClick(p)).toBe(false)
  })
})

describe('the document keeps its diagram', () => {
  it('shows a copy, leaving the original in place', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    const original = pre.querySelector('svg')!

    handleDiagramClick(pre)

    // Still in the article...
    expect(pre.querySelector('svg')).toBe(original)
    // ...and a DIFFERENT node in the popup.
    const shown = stage()!.querySelector('svg')
    expect(shown).not.toBeNull()
    expect(shown).not.toBe(original)
  })

  it('drops the fixed size so the copy fills the popup', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    handleDiagramClick(pre)

    const shown = stage()!.querySelector('svg')!
    expect(shown.hasAttribute('width')).toBe(false)
    expect(shown.hasAttribute('height')).toBe(false)
    // The original is untouched.
    expect(pre.querySelector('svg')!.getAttribute('width')).toBe('400')
  })
})

describe('closing', () => {
  it('hides and empties the stage', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    handleDiagramClick(pre)
    expect(isDiagramViewerOpen()).toBe(true)

    closeDiagramViewer()
    expect(isDiagramViewerOpen()).toBe(false)
    // Leaving the clone behind would keep a whole SVG alive per open.
    expect(stage()!.childNodes).toHaveLength(0)
  })

  it('is safe to call when already closed', () => {
    expect(() => closeDiagramViewer()).not.toThrow()
    expect(isDiagramViewerOpen()).toBe(false)
  })

  it('reuses one overlay across repeated opens', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    handleDiagramClick(pre)
    closeDiagramViewer()
    handleDiagramClick(pre)
    expect(
      document.querySelectorAll(`.${className.DIAGRAM_MODAL}`),
    ).toHaveLength(1)
  })
})

describe('zoom', () => {
  it('starts at 100% and resets on each open', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    handleDiagramClick(pre)

    const label = overlay()!.querySelector<HTMLElement>(
      `.${className.DIAGRAM_ZOOM_LABEL}`,
    )!
    expect(label.textContent).toBe('100%')

    // Zoom in, close, reopen: the second view must not inherit the first.
    const zoomIn = Array.from(
      overlay()!.querySelectorAll<HTMLButtonElement>(
        `.${className.DIAGRAM_BTN}`,
      ),
    ).find(b => b.title === 'Zoom in')!
    zoomIn.click()
    expect(label.textContent).not.toBe('100%')

    closeDiagramViewer()
    handleDiagramClick(pre)
    expect(label.textContent).toBe('100%')
  })

  it('zooms in and out around 100%', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    handleDiagramClick(pre)

    const buttons = Array.from(
      overlay()!.querySelectorAll<HTMLButtonElement>(
        `.${className.DIAGRAM_BTN}`,
      ),
    )
    const zoomIn = buttons.find(b => b.title === 'Zoom in')!
    const zoomOut = buttons.find(b => b.title === 'Zoom out')!
    const label = overlay()!.querySelector<HTMLElement>(
      `.${className.DIAGRAM_ZOOM_LABEL}`,
    )!

    zoomIn.click()
    const zoomed = Number.parseInt(label.textContent!, 10)
    expect(zoomed).toBeGreaterThan(100)

    zoomOut.click()
    expect(Number.parseInt(label.textContent!, 10)).toBe(100)
  })

  it('clamps rather than zooming without limit', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    handleDiagramClick(pre)

    const zoomIn = Array.from(
      overlay()!.querySelectorAll<HTMLButtonElement>(
        `.${className.DIAGRAM_BTN}`,
      ),
    ).find(b => b.title === 'Zoom in')!
    for (let i = 0; i < 50; i++) {
      zoomIn.click()
    }
    const label = overlay()!.querySelector<HTMLElement>(
      `.${className.DIAGRAM_ZOOM_LABEL}`,
    )!
    expect(Number.parseInt(label.textContent!, 10)).toBeLessThanOrEqual(800)
  })

  it('restores 100% via the reset button', () => {
    const pre = withSvg(mermaidBlock())
    document.body.append(pre)
    handleDiagramClick(pre)

    const buttons = Array.from(
      overlay()!.querySelectorAll<HTMLButtonElement>(
        `.${className.DIAGRAM_BTN}`,
      ),
    )
    buttons.find(b => b.title === 'Zoom in')!.click()
    buttons.find(b => b.title === 'Reset zoom')!.click()

    const label = overlay()!.querySelector<HTMLElement>(
      `.${className.DIAGRAM_ZOOM_LABEL}`,
    )!
    expect(label.textContent).toBe('100%')
  })
})

describe('graphviz', () => {
  it('opens for a graphviz block too', () => {
    const pre = document.createElement('pre')
    pre.classList.add(GRAPHVIZ_CLASS)
    withSvg(pre)
    document.body.append(pre)
    expect(handleDiagramClick(pre)).toBe(true)
  })
})

describe('openDiagramViewer', () => {
  it('accepts an SVG directly', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    document.body.append(svg)
    openDiagramViewer(svg)
    expect(isDiagramViewerOpen()).toBe(true)
  })
})
