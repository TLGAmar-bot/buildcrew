// Keeps the mobile / installed-PWA viewport locked: no pinch-zoom, no
// two-finger panning. Normal single-finger scrolling and taps still work.
export function installViewportLock() {
  if (typeof document === 'undefined') return () => {}

  const block = (event: Event) => {
    event.preventDefault()
  }

  // iOS Safari emits proprietary gesture* events for pinch-zoom, even in
  // versions that ignore user-scalable=no in the viewport meta tag.
  const gestureEvents = ['gesturestart', 'gesturechange', 'gestureend']

  // Two-finger touches are zoom/pan attempts; single-finger touches pass
  // through untouched so scrolling, tapping and text selection still work.
  const blockMultiTouch = (event: TouchEvent) => {
    if (event.touches.length > 1) event.preventDefault()
  }

  for (const name of gestureEvents) {
    document.addEventListener(name, block, { passive: false })
  }
  document.addEventListener('touchstart', blockMultiTouch, { passive: false })
  document.addEventListener('touchmove', blockMultiTouch, { passive: false })

  return () => {
    for (const name of gestureEvents) {
      document.removeEventListener(name, block)
    }
    document.removeEventListener('touchstart', blockMultiTouch)
    document.removeEventListener('touchmove', blockMultiTouch)
  }
}
