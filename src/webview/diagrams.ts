/**
 * Client-side Graphviz and Mermaid rendering.
 *
 * Ported from md-reader's src/plugins/graphviz-renderer.ts, extended to cover
 * mermaid (which the source rendered at markdown-it time via
 * `@md-reader/markdown-it-mermaid`; here the host emits a placeholder and the
 * webview owns rendering, so the theme re-render lives on this side).
 *
 * LAZY LOADING
 * ------------
 * `mermaid` and `@viz-js/viz` total ~4.8MB minified, and most documents
 * contain no diagrams at all. Both are therefore reached through `import()`,
 * which esbuild turns into a separate chunk under dist/chunks/ because the
 * webview bundle is built with `format: 'esm'` + `splitting: true`. The cost is
 * paid on the first diagram, not on every preview.
 *
 * The loaders are memoised so concurrent placeholders share one download, and
 * a render failure still degrades gracefully: the diagram source stays visible
 * as preformatted text with a one-line note explaining the syntax error.
 */
import {
  GRAPHVIZ_CLASS,
  GRAPHVIZ_CONTENT_CLASS,
  GRAPHVIZ_ERROR_CLASS,
  GRAPHVIZ_SOURCE_ATTR,
  GRAPHVIZ_STATUS_ATTR,
  MERMAID_CLASS,
  MERMAID_ERROR_CLASS,
  MERMAID_SOURCE_ATTR,
  MERMAID_STATUS_ATTR,
} from './class-name'
import { decodeGraphvizSource } from './decode'
import type { PreviewTheme } from '../preview/messages'

/* -------------------------------------------------------------------------- */
/* Lazy dependency loading                                                     */
/* -------------------------------------------------------------------------- */

interface VizModule {
  instance(): Promise<{ renderSVGElement(source: string): SVGElement }>
}

interface MermaidModule {
  initialize(config: Record<string, unknown>): void
  render(id: string, source: string): Promise<{ svg: string }>
  registerLayoutLoaders(loaders: unknown): void
}

let vizPromise: Promise<VizModule | null> | null = null
let mermaidPromise: Promise<MermaidModule | null> | null = null

function getViz(): Promise<VizModule | null> {
  if (!vizPromise) {
    vizPromise = import('@viz-js/viz') as unknown as Promise<VizModule | null>
  }
  return vizPromise
}

function getMermaid(): Promise<MermaidModule | null> {
  if (!mermaidPromise) {
    // `layout: elk` is a PLUGIN, not built into mermaid. Without registering it
    // a diagram asking for elk silently falls back to dagre — no error, just a
    // different and usually much wider layout — so it is registered here, once,
    // alongside the mermaid import rather than at first use.
    mermaidPromise = Promise.all([
      import('mermaid'),
      import('@mermaid-js/layout-elk'),
    ]).then(([mermaidModule, elkModule]) => {
      const mermaid = mermaidModule.default as unknown as MermaidModule
      mermaid.registerLayoutLoaders(elkModule.default)
      return mermaid
    })
  }
  return mermaidPromise
}

/* -------------------------------------------------------------------------- */
/* Shared helpers                                                              */
/* -------------------------------------------------------------------------- */

function createErrorElement(message: string, cls: string): HTMLElement {
  const error = document.createElement('div')
  error.className = cls
  error.textContent = message
  return error
}

/** Read a placeholder's encoded source, falling back to its text content. */
function readSource(element: HTMLElement, attr: string): string | null {
  const encoded = element.getAttribute(attr)
  if (encoded) {
    try {
      return decodeGraphvizSource(encoded)
    } catch {
      /* fall through to text content */
    }
  }
  const text = element.textContent
  return text && text.trim() ? text : null
}

/* -------------------------------------------------------------------------- */
/* Graphviz                                                                    */
/* -------------------------------------------------------------------------- */

async function renderGraphvizElement(element: HTMLElement): Promise<void> {
  const status = element.getAttribute(GRAPHVIZ_STATUS_ATTR)
  if (status === 'rendering' || status === 'ready') {
    return
  }

  const code = readSource(element, GRAPHVIZ_SOURCE_ATTR)
  if (!code) {
    return
  }

  const codeElement = element.querySelector(`.${GRAPHVIZ_CONTENT_CLASS}`)
  element.querySelector(`.${GRAPHVIZ_ERROR_CLASS}`)?.remove()
  element.setAttribute(GRAPHVIZ_STATUS_ATTR, 'rendering')

  try {
    const viz = await getViz()
    if (!viz) {
      throw new Error('Graphviz rendering is unavailable.')
    }
    const instance = await viz.instance()
    const svg = instance.renderSVGElement(code)
    svg.classList.add(`${GRAPHVIZ_CLASS}-svg`)
    codeElement?.replaceWith(svg)
    element.setAttribute(GRAPHVIZ_STATUS_ATTR, 'ready')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!codeElement) {
      const fallbackCode = document.createElement('code')
      fallbackCode.className = GRAPHVIZ_CONTENT_CLASS
      fallbackCode.textContent = code
      element.appendChild(fallbackCode)
    }
    element.appendChild(createErrorElement(message, GRAPHVIZ_ERROR_CLASS))
    element.setAttribute(GRAPHVIZ_STATUS_ATTR, 'error')
  }
}

/** Render every pending graphviz placeholder inside a container. */
export async function renderGraphviz(container: ParentNode): Promise<void> {
  const elements = Array.from(
    container.querySelectorAll<HTMLElement>(`.${GRAPHVIZ_CLASS}`),
  )
  await Promise.all(elements.map(element => renderGraphvizElement(element)))
}

/* -------------------------------------------------------------------------- */
/* Mermaid                                                                     */
/* -------------------------------------------------------------------------- */

let mermaidSeq = 0
let mermaidInitializedTheme: PreviewTheme | null = null

/**
 * Configure mermaid for a theme. The source did this by re-rendering the whole
 * document through markdown-it with `theme: dark | default`; we keep the same
 * mapping and re-render only the diagrams.
 */
function initializeMermaid(mermaid: MermaidModule, theme: PreviewTheme): void {
  if (mermaidInitializedTheme === theme) {
    return
  }
  mermaid.initialize({
    startOnLoad: false,
    theme: theme === 'dark' ? 'dark' : 'default',
    securityLevel: 'strict',
    fontFamily: 'var(--vscode-font-family, sans-serif)',
  })
  mermaidInitializedTheme = theme
}

async function renderMermaidElement(
  element: HTMLElement,
  theme: PreviewTheme,
): Promise<void> {
  const status = element.getAttribute(MERMAID_STATUS_ATTR)
  if (status === 'rendering') {
    return
  }

  const code = readSource(element, MERMAID_SOURCE_ATTR)
  if (!code) {
    return
  }

  element.querySelector(`.${MERMAID_ERROR_CLASS}`)?.remove()
  element.setAttribute(MERMAID_STATUS_ATTR, 'rendering')

  try {
    const mermaid = await getMermaid()
    if (!mermaid) {
      throw new Error('Mermaid rendering is unavailable.')
    }
    initializeMermaid(mermaid, theme)
    const { svg } = await mermaid.render(
      `markdown-lens-mermaid-${++mermaidSeq}`,
      code,
    )
    element.innerHTML = svg
    element.setAttribute(MERMAID_STATUS_ATTR, 'ready')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // Restore the source so a failed diagram still shows its code.
    element.textContent = code
    element.appendChild(createErrorElement(message, MERMAID_ERROR_CLASS))
    element.setAttribute(MERMAID_STATUS_ATTR, 'error')
  }
}

/**
 * Render every mermaid placeholder inside a container.
 *
 * `force` re-renders diagrams already marked `ready`, which is what a theme
 * change needs - mermaid bakes theme colours into the generated SVG.
 */
export async function renderMermaid(
  container: ParentNode,
  theme: PreviewTheme,
  force = false,
): Promise<void> {
  const elements = Array.from(
    container.querySelectorAll<HTMLElement>(`.${MERMAID_CLASS}`),
  ).filter(
    element => force || element.getAttribute(MERMAID_STATUS_ATTR) !== 'ready',
  )

  if (force) {
    for (const element of elements) {
      element.setAttribute(MERMAID_STATUS_ATTR, 'pending')
    }
  }

  await Promise.all(
    elements.map(element => renderMermaidElement(element, theme)),
  )
}

/** Render both diagram kinds for freshly inserted content. */
export async function renderDiagrams(
  container: ParentNode,
  theme: PreviewTheme,
): Promise<void> {
  await Promise.all([
    renderGraphviz(container),
    renderMermaid(container, theme),
  ])
}
