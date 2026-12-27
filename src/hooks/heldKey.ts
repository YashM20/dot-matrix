/** `performance.now()` of the last held key a card page sent its card (`WidgetPreset.keys`, #534). That input reaches the
 *  card as data, not through its controls, so a still it re-samples may start the card's game (DotCanvas). Its own module:
 *  every card reads it, and the input layer (`./useControlInput.ts`) is a lazy chunk the card page needn't import. */
let heldKeyAt = -Infinity
/** A card page's held key went down: called from the key event itself (src/components/widget/heldKeys.ts), so the
 *  time is there before the render it causes, and every effect of that render reads it. */
export const noteHeldKey = () => { heldKeyAt = performance.now() }
/** When a card page's held key last went down. */
export const heldKeyTime = () => heldKeyAt
/** The visitor's last press on a card: its own input (`inputAt`, the input layer's last commit) or a held key on its page. */
export const pressTime = (inputAt: number) => Math.max(inputAt, heldKeyAt)
