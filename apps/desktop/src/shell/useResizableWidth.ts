import { useCallback, useRef, useState } from 'react'

interface UseResizableWidthOptions {
  storageKey?: string
  initial: number
  min: number
  max: number
  /** 拖右侧分割条向右变宽；拖左侧分割条向左变宽 */
  direction: 'right' | 'left'
}

export interface ResizableWidth {
  width: number
  setWidth: (width: number) => void
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void
}

export function useResizableWidth({
  storageKey,
  initial,
  min,
  max,
  direction,
}: UseResizableWidthOptions): ResizableWidth {
  const [width, setWidth] = useState(() => {
    if (!storageKey) return initial
    try {
      const stored = Number(localStorage.getItem(storageKey))
      if (Number.isFinite(stored) && stored >= min && stored <= max) return stored
    } catch {
      // ignore
    }
    return initial
  })

  const widthRef = useRef(width)
  widthRef.current = width

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault()
      const handle = event.currentTarget
      const startX = event.clientX
      const startWidth = widthRef.current

      if (typeof handle.setPointerCapture === 'function') {
        try {
          handle.setPointerCapture(event.pointerId)
        } catch {
          // ignore
        }
      }

      document.body.classList.add('resizing')

      const handleMove = (moveEvent: PointerEvent) => {
        const delta =
          direction === 'right'
            ? moveEvent.clientX - startX
            : startX - moveEvent.clientX
        const next = Math.min(max, Math.max(min, startWidth + delta))
        widthRef.current = next
        setWidth(next)
      }

      const handleUp = () => {
        handle.removeEventListener('pointermove', handleMove)
        handle.removeEventListener('pointerup', handleUp)
        handle.removeEventListener('pointercancel', handleUp)
        if (
          typeof handle.hasPointerCapture === 'function' &&
          handle.hasPointerCapture(event.pointerId)
        ) {
          handle.releasePointerCapture(event.pointerId)
        }
        document.body.classList.remove('resizing')
        if (storageKey) {
          try {
            localStorage.setItem(storageKey, String(widthRef.current))
          } catch {
            // ignore
          }
        }
      }

      handle.addEventListener('pointermove', handleMove)
      handle.addEventListener('pointerup', handleUp)
      handle.addEventListener('pointercancel', handleUp)
    },
    [direction, max, min, storageKey],
  )

  const setWidthValue = useCallback(
    (next: number) => {
      const clamped = Math.min(max, Math.max(min, next))
      widthRef.current = clamped
      setWidth(clamped)
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, String(clamped))
        } catch {
          // ignore
        }
      }
    },
    [max, min, storageKey],
  )

  return { width, setWidth: setWidthValue, onPointerDown }
}
