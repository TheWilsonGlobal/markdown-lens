/**
 * @vitest-environment jsdom
 *
 * The find widget rewrites live DOM, so the load-bearing property is that
 * clearing highlights restores the original tree exactly. If it does not, every
 * keystroke fragments the document a little more and rendered diagrams or
 * attached listeners are lost.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import className from '../src/webview/class-name'
import { createFind } from '../src/webview/find'

function scopeWith(html: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.replaceChildren(host)
  return host
}

/** Drive the widget the way a user would: type, then read the counter. */
function type(widget: HTMLElement, value: string): void {
  const input = widget.querySelector<HTMLInputElement>(
    `.${className.FIND_INPUT}`,
  )!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function countText(widget: HTMLElement): string {
  return (
    widget.querySelector<HTMLElement>(`.${className.FIND_COUNT}`)
      ?.textContent ?? ''
  )
}

function marks(scope: HTMLElement): HTMLElement[] {
  return Array.from(
    scope.querySelectorAll<HTMLElement>(`.${className.FIND_MATCH}`),
  )
}

beforeEach(() => {
  document.body.replaceChildren()
})

describe('find widget', () => {
  it('highlights every literal match', () => {
    const scope = scopeWith('<p>alpha beta alpha</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'alpha')
    expect(marks(scope)).toHaveLength(2)
    expect(countText(find.element)).toBe('1 of 2')
  })

  it('matches case-insensitively', () => {
    const scope = scopeWith('<p>Alpha ALPHA alpha</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'alpha')
    expect(marks(scope)).toHaveLength(3)
  })

  it('finds several matches inside one text node', () => {
    // Exercises the split/advance arithmetic, which is the easy thing to get
    // wrong: consuming the wrong offset drops or duplicates matches.
    const scope = scopeWith('<p>aaa</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'a')
    expect(marks(scope)).toHaveLength(3)
  })

  it('restores the original DOM when cleared', () => {
    const scope = scopeWith('<p>alpha beta alpha</p>')
    const before = scope.innerHTML
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'alpha')
    expect(marks(scope).length).toBeGreaterThan(0)

    find.close()
    // The widget itself lives in the scope, so compare the paragraph only.
    expect(scope.querySelector('p')!.outerHTML).toBe(
      new DOMParser().parseFromString(before, 'text/html').querySelector('p')!
        .outerHTML,
    )
    expect(marks(scope)).toHaveLength(0)
  })

  it('does not fragment text nodes across repeated searches', () => {
    const scope = scopeWith('<p>alpha beta alpha</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'alpha')
    type(find.element, 'beta')
    type(find.element, '')
    // One text node again, not the shrapnel of three searches.
    expect(scope.querySelector('p')!.childNodes).toHaveLength(1)
  })

  it('reports no results for a miss', () => {
    const scope = scopeWith('<p>alpha</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'zzz')
    expect(marks(scope)).toHaveLength(0)
    expect(countText(find.element)).toBe('No results')
  })

  it('never searches its own input', () => {
    // The widget lives inside the scope it searches; without the BUTTON/INPUT
    // skip it would match its own placeholder and recurse visually.
    const scope = scopeWith('<p>nothing here</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'Find')
    expect(marks(scope)).toHaveLength(0)
  })

  it('skips folded-away content', () => {
    const scope = scopeWith('<p>alpha</p><p hidden>alpha</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'alpha')
    expect(marks(scope)).toHaveLength(1)
  })

  it('marks exactly one match active and advances with Enter', () => {
    const scope = scopeWith('<p>alpha alpha alpha</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'alpha')

    const active = () =>
      marks(scope).findIndex(m =>
        m.classList.contains(className.FIND_MATCH_ACTIVE),
      )
    expect(active()).toBe(0)

    const input = find.element.querySelector<HTMLInputElement>(
      `.${className.FIND_INPUT}`,
    )!
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    )
    expect(active()).toBe(1)
    expect(countText(find.element)).toBe('2 of 3')
  })

  it('wraps around at the end', () => {
    const scope = scopeWith('<p>a a</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'a')
    const input = find.element.querySelector<HTMLInputElement>(
      `.${className.FIND_INPUT}`,
    )!
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(countText(find.element)).toBe('1 of 2')
  })

  it('opens and closes', () => {
    const scope = scopeWith('<p>alpha</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    expect(find.isOpen()).toBe(false)
    expect(find.element.hidden).toBe(true)

    find.open()
    expect(find.isOpen()).toBe(true)
    expect(find.element.hidden).toBe(false)

    find.close()
    expect(find.isOpen()).toBe(false)
    expect(find.element.hidden).toBe(true)
  })

  it('drops stale highlights on refresh when closed', () => {
    const scope = scopeWith('<p>alpha</p>')
    const find = createFind(scope, 'document', () => {})
    scope.append(find.element)
    find.open()
    type(find.element, 'alpha')
    find.close()
    find.refresh()
    expect(marks(scope)).toHaveLength(0)
  })
})

/**
 * The outline's find is always on screen, so "close" cannot mean "hide" - that
 * would leave the pane with no visible way to search again.
 */
describe('persistent find widget', () => {
  it('starts visible and open', () => {
    const scope = scopeWith('<p>alpha</p>')
    const find = createFind(scope, 'outline', () => {}, true)
    scope.append(find.element)
    expect(find.element.hidden).toBe(false)
    expect(find.isOpen()).toBe(true)
  })

  it('clears the query on close but stays visible', () => {
    const scope = scopeWith('<p>alpha</p>')
    const find = createFind(scope, 'outline', () => {}, true)
    scope.append(find.element)
    type(find.element, 'alpha')
    expect(marks(scope)).toHaveLength(1)

    find.close()
    const input = find.element.querySelector<HTMLInputElement>(
      `.${className.FIND_INPUT}`,
    )!
    expect(input.value).toBe('')
    expect(marks(scope)).toHaveLength(0)
    expect(find.element.hidden).toBe(false)
    expect(find.isOpen()).toBe(true)
  })

  it('still searches after being closed once', () => {
    const scope = scopeWith('<p>alpha</p>')
    const find = createFind(scope, 'outline', () => {}, true)
    scope.append(find.element)
    type(find.element, 'alpha')
    find.close()
    type(find.element, 'alpha')
    expect(marks(scope)).toHaveLength(1)
  })

  it('re-runs the live query on refresh', () => {
    const scope = scopeWith('<p>alpha</p>')
    const find = createFind(scope, 'outline', () => {}, true)
    scope.append(find.element)
    type(find.element, 'alpha')
    // Content replaced underneath, as a re-render does.
    scope.querySelector('p')!.textContent = 'alpha alpha'
    find.refresh()
    expect(marks(scope)).toHaveLength(2)
  })
})
