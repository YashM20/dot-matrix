/**
 * Typed keys in card data (#673). A button control with `text` (src/engine/context.ts) is a typing surface: the host
 * writes every key typed into it to `data[text]` as one number, a `textId` of `<count>:<the last keys>`. `count` is how
 * many keys the field has sent; the tail holds the last `TAIL` of them, folded to the 5 × 7 font, with `BACK` for
 * Backspace and `ENTER` for Enter. Data is read once a frame, so a frame that comes after several keys still gets every
 * one of them: a card keeps the count it has read and takes the keys after it (`keysSince`).
 */
import { foldText, textId, textOf } from './text'

/** Keys the tail keeps: more than any frame sees between two reads. */
export const TAIL = 32
export const BACK = '\b', ENTER = '\n'

/** The data value for `count` keys sent, the last of them `tail`. */
export const writeKeys = (count: number, tail: string): number => textId(`${count}:${tail.slice(-TAIL)}`, true)

/**
 * The keys sent after the `seen`th, and the new count. A count under `seen` is a new field (the card was drawn again
 * from scratch): its keys all count.
 */
export function keysSince(id: number | undefined, seen: number): { keys: string; count: number } {
  const s = textOf(id), i = s.indexOf(':'), count = i > 0 ? Number(s.slice(0, i)) : 0
  if (!(count > 0)) return { keys: '', count: 0 }
  const tail = s.slice(i + 1), fresh = count < seen ? count : count - seen
  return { keys: tail.slice(Math.max(0, tail.length - fresh)), count }
}

/** A typed character as the card can strike it: one glyph of the font, or '' when it has none. */
export const strikeOf = (ch: string): string => foldText(ch).text.slice(0, 1)

/** A field's key stream: `send` folds a run of typed text (or `BACK` / `ENTER`) into it and returns the data value. */
export function keyStream() {
  let count = 0, tail = ''
  return {
    send(keys: string): number | null {
      let added = 0
      for (const ch of keys) {
        const k = ch === BACK || ch === ENTER ? ch : strikeOf(ch)
        if (!k) continue
        tail = (tail + k).slice(-TAIL); count++; added++
      }
      return added ? writeKeys(count, tail) : null
    },
  }
}
