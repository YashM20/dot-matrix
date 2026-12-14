/**
 * The live camera (#745): pan and zoom move the view between React renders. A gesture (wheel, Ctrl/⌘ + wheel, pinch,
 * Space-drag, the Hand tool, the middle button) calls `moveCam` per input event. That writes the camera onto the
 * viewport as three CSS custom properties (`--cam-x`, `--cam-y` in px, `--cam-z`); the world layer and every overlay
 * mark place themselves by them in CSS, so nothing re-renders. The gesture commits the camera to the store once, when
 * it settles: the wheel after `SETTLE_MS` without an event, a drag or pinch when the pointer lifts (`settleCam`).
 *
 * Whatever reads the camera outside React (hit tests, the marquee, the render loop, zoom to fit, reveal) reads
 * `viewCam()`: the live camera while a gesture moves it, else the store's. A store write (`setCam`, `zoomAt`, `fit`)
 * replaces a live camera without committing it (`dropLive`). The camera is not part of the document: no undo step.
 */
import { clampZ, type Camera } from './input'

/** Quiet time after the last wheel event before the camera commits (one React render per wheel gesture). */
export const SETTLE_MS = 120

let live: Camera | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let el: HTMLElement | null = null
let committed: () => Camera = () => ({ x: 0, y: 0, z: 1 })
let commit: (c: Camera) => void = () => {}

/** The store's side (store.ts): how to read the committed camera and how to commit one. */
export function bindCamStore(read: () => Camera, write: (c: Camera) => void) { committed = read; commit = write }

/** The camera on screen: the live one mid-gesture, else the store's. */
export const viewCam = (): Camera => live ?? committed()
/** The live camera, while a gesture is ahead of the store. */
export const liveCam = (): Camera | undefined => live

function paint(c: Camera) {
  if (!el) return
  const st = el.style
  st.setProperty('--cam-x', `${c.x}px`); st.setProperty('--cam-y', `${c.y}px`); st.setProperty('--cam-z', String(c.z))
  if (live) el.dataset.moving = ''; else delete el.dataset.moving
}

/**
 * Move the view to `c` now, without a render. `wheel`: it commits on its own once the wheel is quiet; otherwise the
 * gesture calls `settleCam` when it ends.
 */
export function moveCam(c: Camera, wheel = false) {
  live = { x: c.x, y: c.y, z: clampZ(c.z) }
  clearTimeout(timer); timer = wheel ? setTimeout(settleCam, SETTLE_MS) : undefined
  paint(live)
}
/** The gesture ended: commit the live camera to the store (one render). Nothing live: nothing to do. */
export function settleCam() {
  clearTimeout(timer); timer = undefined
  const c = live
  if (!c) return
  live = undefined
  commit(c)
  paint(viewCam())
}
/** A store write replaces the live camera: drop it without committing. */
export function dropLive() { clearTimeout(timer); timer = undefined; live = undefined }

/** The viewport the camera is painted on (Canvas.tsx), or null when it unmounts. */
export function bindView(node: HTMLElement | null) { el = node; if (node) paint(viewCam()) }
/** The store's camera changed: paint it (store.ts subscribes this). */
export function repaintView() { paint(viewCam()) }

// ── CSS that follows the camera: the overlay's marks (CanvasOverlay.tsx, OnCanvas.tsx) place themselves with these
/** A world x on screen, plus `dx` screen px. */
export const camX = (wx: number, dx = 0) => `calc(${wx}px * var(--cam-z) + var(--cam-x)${dx ? ` + ${dx}px` : ''})`
/** A world y on screen, plus `dy` screen px. */
export const camY = (wy: number, dy = 0) => `calc(${wy}px * var(--cam-z) + var(--cam-y)${dy ? ` + ${dy}px` : ''})`
/** A world length on screen, at least `min` px. */
export const camLen = (w: number, min?: number) => min === undefined ? `calc(${w}px * var(--cam-z))` : `max(${min}px, ${w}px * var(--cam-z))`
/** A world box [x0, y0, x1, y1] on screen. */
export const camBox = (b: readonly [number, number, number, number]) => ({ left: camX(b[0]), top: camY(b[1]), width: camLen(b[2] - b[0]), height: camLen(b[3] - b[1]) })
