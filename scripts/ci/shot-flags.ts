/**
 * Release flags for the CI shots (scripts/ci/shots.ts, #524): a shot shows what a visitor sees, so the flags keep
 * their visitor defaults (src/site/flags.ts) unless an option asks for one. `launch` seeds `make` and `lab` on for the
 * probes (scripts/lib/cdp.ts); the shots leave both out of the seed, then save per item only what its options ask for.
 * Pure, so `scripts/verify/flags.ts` checks it in Node.
 */
import type { Flags } from '../lib/cdp'

/** `launch(…, { flags: SHOT_SEED })`: no probe seed, every flag starts at the visitor's value. */
export const SHOT_SEED: Flags = { make: null, lab: null }

/** The overrides one item saves before its page loads: on when an option asks, else dropped (`null`). */
export const shotFlags = (opts: readonly string[]): Flags => ({
  xray: opts.includes('xray') || opts.includes('xray-dot') ? true : null,
  // `other-tab` shows MAKE's two-tab note, so it needs MAKE too
  make: opts.includes('make') || opts.includes('other-tab') ? true : null,
  lab: opts.includes('lab') ? true : null,
})
