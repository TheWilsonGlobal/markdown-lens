/**
 * Covers the hand-rolled throttle/debounce in src/webview/dom.ts.
 *
 * These are imported read-only; the module is not modified here. `dom.ts` also
 * contains DOM helpers, but the two timing functions do not touch `document`
 * at module scope, so a node environment can import them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { throttle, debounce } from '../src/webview/dom'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('throttle', () => {
  it('fires immediately on the leading edge', () => {
    const fn = vi.fn()
    throttle(fn, 100)()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('suppresses calls inside the window but runs a trailing call', () => {
    // The trailing call is the point: the last scroll position must not be
    // dropped, or the scroll-spy settles on a stale heading.
    const fn = vi.fn()
    const throttled = throttle(fn, 100)

    throttled()
    expect(fn).toHaveBeenCalledTimes(1)

    throttled()
    throttled()
    throttled()
    expect(fn).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('collapses a burst into a single trailing call, not one per call', () => {
    const fn = vi.fn()
    const throttled = throttle(fn, 100)

    for (let i = 0; i < 20; i++) {
      throttled()
    }
    vi.advanceTimersByTime(500)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('fires on the leading edge again once the window has fully elapsed', () => {
    const fn = vi.fn()
    const throttled = throttle(fn, 100)

    throttled()
    vi.advanceTimersByTime(200)
    expect(fn).toHaveBeenCalledTimes(1)

    throttled()
    expect(fn).toHaveBeenCalledTimes(2)
  })
})

describe('debounce', () => {
  it('does not fire until the wait elapses', () => {
    const fn = vi.fn()
    const debounced = debounce(fn, 100)

    debounced()
    expect(fn).not.toHaveBeenCalled()

    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('restarts the timer on each call, firing once at the end', () => {
    const fn = vi.fn()
    const debounced = debounce(fn, 100)

    debounced()
    vi.advanceTimersByTime(50)
    debounced()
    vi.advanceTimersByTime(50)
    expect(fn).not.toHaveBeenCalled()

    vi.advanceTimersByTime(50)
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
