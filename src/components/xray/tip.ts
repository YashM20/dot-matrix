/**
 * Where the X-ray dot tooltip goes (#502): beside the pointer, on the side that has room for it, so it stays on screen
 * at any width. Right of and below the pointer first, the other side when that one runs out of room, and against the
 * room's edge when neither side has it (a phone, where the tip is wider than half the card). The room is where the tip
 * can show: the viewport, cut to the card body, which clips what runs past it (`overflow: hidden`, DESIGN.md dot-card).
 * All in viewport px: the pointer, the tip's size and the room. Returns the tip's top left corner.
 */
export const TIP_GAP = 12, TIP_EDGE = 8
export interface Room { left: number; top: number; right: number; bottom: number }

/** One axis: the pointer at `p`, a tip `size` long, room from `lo` to `hi`. */
function along(p: number, size: number, lo: number, hi: number): number {
  if (p + TIP_GAP + size <= hi - TIP_EDGE) return p + TIP_GAP
  if (p - TIP_GAP - size >= lo + TIP_EDGE) return p - TIP_GAP - size
  return Math.max(lo + TIP_EDGE, Math.min(hi - TIP_EDGE - size, p + TIP_GAP))
}

/** The room a tip has: the viewport `vw` × `vh` cut to the box that clips it. */
export const roomOf = (clip: Room, vw: number, vh: number): Room =>
  ({ left: Math.max(0, clip.left), top: Math.max(0, clip.top), right: Math.min(vw, clip.right), bottom: Math.min(vh, clip.bottom) })

export function placeTip(x: number, y: number, w: number, h: number, room: Room): { left: number; top: number } {
  return { left: along(x, w, room.left, room.right), top: along(y, h, room.top, room.bottom) }
}
