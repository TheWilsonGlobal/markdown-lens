/**
 * Small DOM helpers for the webview bundle.
 *
 * The source used a hand-rolled `Ele` wrapper class (src/core/ele.ts); inside
 * the webview a couple of functions cover everything we actually need, so the
 * wrapper is not ported.
 */

/** Create an element with a class list and optional attributes. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  attrs?: Record<string, string>,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) {
    node.className = className
  }
  if (attrs) {
    for (const [name, value] of Object.entries(attrs)) {
      node.setAttribute(name, value)
    }
  }
  return node
}

/**
 * Parse a trusted SVG string into an element.
 *
 * The markup is compiled into the bundle, never user input, so there is no
 * injection surface here. `innerHTML` on a detached element keeps the SVG
 * namespace correct, which `createElement('svg')` would not.
 */
export function svg(markup: string): SVGElement | null {
  const holder = document.createElement('div')
  holder.innerHTML = markup.trim()
  return holder.querySelector('svg')
}

/**
 * Trailing-edge-inclusive throttle, matching the semantics of the
 * `lodash.throttle` call the source used for its 100ms scroll handler: the
 * callback fires immediately, then at most once per `wait` ms, and a final
 * trailing call runs so the last scroll position is never dropped.
 */
export function throttle(fn: () => void, wait: number): () => void {
  let last = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  return () => {
    const now = Date.now()
    const remaining = wait - (now - last)

    if (remaining <= 0) {
      if (timer) {
        clearTimeout(timer)
        timer = undefined
      }
      last = now
      fn()
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = undefined
        last = Date.now()
        fn()
      }, remaining)
    }
  }
}

/** Trailing-edge debounce. Used for lightbox resize repositioning. */
export function debounce(fn: () => void, wait: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined

  return () => {
    if (timer) {
      clearTimeout(timer)
    }
    timer = setTimeout(() => {
      timer = undefined
      fn()
    }, wait)
  }
}
