/**
 * Where the X-ray dot tooltip goes (#502): beside the pointer, on the side that has room for it, so it stays inside the
 * viewport at any width. Right of and below the pointer first, the other side when that one runs out of room, and
 * against the viewport's edge when neither side has room (a phone, where the tip is wider than half the screen).
 * All in viewport px: the pointer, the tip's size and the viewport's size. Returns the tip's top left corner.
 */
export const TIP_GAP = 12, TIP_EDGE = 8

/** One axis: the pointer at `p`, a tip `size` long, a viewport `room` long. */
function along(p: number, size: number, room: number): number {
  if (p + TIP_GAP + size <= room - TIP_EDGE) return p + TIP_GAP
  if (p - TIP_GAP - size >= TIP_EDGE) return p - TIP_GAP - size
  return Math.max(TIP_EDGE, Math.min(room - TIP_EDGE - size, p + TIP_GAP))
}

export function placeTip(x: number, y: number, w: number, h: number, vw: number, vh: number): { left: number; top: number } {
  return { left: along(x, w, vw), top: along(y, h, vh) }
}
