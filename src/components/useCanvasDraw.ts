/** DotCanvas's draw functions (./canvasDraw.ts) bound to the card's latest render, with its banded first frame's state. */
import { useEffect, useRef } from 'react'
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import type { GPUPass } from '../engine/renderer/webgl/passes'
import type { DotInstance } from '../engine'
import { drawBufferFrame, drawFrame, type Surface } from './canvasDraw'

export function useCanvasDraw(raw: Record<string, number>, at: Omit<Surface, 'painted' | 'stopBand'>) {
  // DotCanvas is not compiled (React Compiler, preserve-manual-memoization), and neither are the hooks split out of it
  'use no memo'
  // the canvas this card last drew on (null: none yet). A live first frame on another, blank one draws in one go (./firstFrame.ts)
  const paintedRef = useRef<HTMLCanvasElement | null>(null)
  // a heavy card's first live frame, sampled and traced in slices (./firstFrame.ts, #794): live frames wait for it, and
  // any other draw on the card cancels it. It outlives a re-subscription (the backing scale lands right after mount)
  const bandRef = useRef<{ canvas: HTMLCanvasElement; cancel: () => void } | null>(null)
  const stopBand = () => { bandRef.current?.cancel(); bandRef.current = null }
  // unmount only: the band's own task checks that its canvas is still the card's
  useEffect(() => () => { bandRef.current?.cancel(); bandRef.current = null }, [])
  const surface: Surface = { ...at, painted: paintedRef, stopBand }
  /** A dot list, on the CPU or through WebGL2 (`drawFrame`). `drawn` defaults to the card's data. */
  const draw = (canvas: HTMLCanvasElement, frame: DotInstance[], drawn: Record<string, number> = raw, passes: GPUPass[] = [], fallback: DotInstance[] | (() => DotInstance[] | null) = frame) =>
    drawFrame(surface, canvas, frame, drawn, passes, fallback)
  /** A struct-of-arrays frame, or the worker's bitmap of one (`drawBufferFrame`). */
  const drawBuffer = (canvas: HTMLCanvasElement, buf: DotBuffer, drawn: Record<string, number>, bitmap?: ImageBitmap, prev?: DotBuffer) =>
    drawBufferFrame(surface, canvas, buf, drawn, bitmap, prev)
  return { surface, paintedRef, bandRef, stopBand, draw, drawBuffer }
}
