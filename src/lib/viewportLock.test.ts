// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { installViewportLock } from './viewportLock'

const touchEvent = (type: string, fingerCount: number) => {
  const event = new Event(type, { cancelable: true })
  Object.defineProperty(event, 'touches', {
    value: Array.from({ length: fingerCount }, () => ({})),
  })
  return event
}

describe('installViewportLock', () => {
  let cleanup: (() => void) | undefined

  afterEach(() => {
    cleanup?.()
    cleanup = undefined
  })

  it('blocks pinch and Safari gesture zoom attempts', () => {
    cleanup = installViewportLock()

    const gesture = new Event('gesturestart', { cancelable: true })
    document.dispatchEvent(gesture)
    expect(gesture.defaultPrevented).toBe(true)

    const pinchStart = touchEvent('touchstart', 2)
    document.dispatchEvent(pinchStart)
    expect(pinchStart.defaultPrevented).toBe(true)

    const pinchMove = touchEvent('touchmove', 2)
    document.dispatchEvent(pinchMove)
    expect(pinchMove.defaultPrevented).toBe(true)
  })

  it('leaves single-finger scrolling and taps alone', () => {
    cleanup = installViewportLock()

    const touchStart = touchEvent('touchstart', 1)
    document.dispatchEvent(touchStart)
    expect(touchStart.defaultPrevented).toBe(false)

    const touchMove = touchEvent('touchmove', 1)
    document.dispatchEvent(touchMove)
    expect(touchMove.defaultPrevented).toBe(false)
  })
})
