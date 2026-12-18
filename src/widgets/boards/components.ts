/**
 * Board 8 — primitive components strip (bottom row of public/images/henry-example-interface-system.png):
 * TOGGLE / PILL / SLIDER / ICON BUTTON / STATUS DOT. TILE cards (144×144): outlines are dotted
 * stadiums and rings of fine dot sites, knobs and status dots are single big sites, button text
 * sits on a 1.3 lattice. Red (`active`) is the board's one accent: the destructive pill, the
 * second slider and the live status dot.
 *
 * COMPONENTS v2 (P2): interactive cards in the same vocabulary. Each declares `controls` (hit
 * boxes in card cells bound to data keys) and is a pure function of ctx: `data`, `hover`,
 * `pressed`, `focus` and `t`. Interaction grammar:
 *   hover — a two-step glow halo just outside the control, in `value` at low values (never red);
 *   press — the control's own dots drop one quantize step (PRESS: dimmer and smaller);
 *   focus — marching dots on an outline around the control, phase advancing with `t`;
 *   red   — only the one live element of a card (caret, progress head, spinner head).
 *
 * The cards live by kind: `./components-basic.ts` (the strip), `./components-controls.ts` (value and choice controls),
 * `./components-entry.ts` (keypad, text field), `./components-feedback.ts` (progress, loaders, toast) and
 * `./components-pickers.ts`; what they share is in `./components-shared.ts`.
 */
import { pickerCards } from './components-pickers'
import { iconButtonCard, pillCard, sliderCard, statusDotCard, toggleCard } from './components-basic'
import { checkCard, chipsCard, knobCard, segmentedCard, stepperCard, steppedSliderCard, tabsCard } from './components-controls'
import { keypadCard, textFieldCard } from './components-entry'
import { loadersCard, progressCard, toastCard } from './components-feedback'
// the primitives live in components-kit.ts; other boards import them from there
export { OUTLINE, PRESS, at, circle, dimmed, glow, marching, rr, rrect, stadium, states, ui, type Shape, type UiState } from './components-kit'
export {
  checkCard, chipsCard, iconButtonCard, keypadCard, knobCard, loadersCard, pillCard, progressCard, segmentedCard, sliderCard,
  statusDotCard, stepperCard, steppedSliderCard, tabsCard, textFieldCard, toastCard, toggleCard,
}

export const componentsBoard = [
  toggleCard, pillCard, sliderCard, iconButtonCard, statusDotCard,
  segmentedCard, steppedSliderCard, knobCard, stepperCard, checkCard,
  tabsCard, progressCard, loadersCard, keypadCard, textFieldCard,
  chipsCard, toastCard, ...pickerCards,
]
