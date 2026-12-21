/**
 * What the sampling worker's build sees instead of `./desk.ts` (vite.config.ts `mainThreadOnly`): the three pure-demo
 * desk tools (calculator, label maker, typewriter), which run in the worker while idle (`localState: () => S.own`).
 * The printer reads this tab's visit and keeps its paper on the main thread, so it stays out of the worker chunk.
 */
import type { WidgetPreset } from '../types'
import { deskCalc } from './desk-calc'
import { deskLabel } from './desk-label'
import { deskTypewriter } from './desk-typewriter'

export const deskBoard: WidgetPreset[] = [deskCalc, deskLabel, deskTypewriter]
