/**
 * The `split` release flag (#434, #519) as the number the canvas buffer renderer takes: dots a split fill holds,
 * `SPLIT_CHUNK` with the flag on, 0 (one fill per tone and opacity step) off. The engine never reads a flag; DotCanvas
 * passes this to its own draws and sends it with each worker frame request (`px.split`), which the worker reads back
 * through `splitFrom`.
 */
import { SPLIT_CHUNK } from '../engine/renderer/canvasSplit'
import { flag } from './flags'

/** Dots a split fill holds on this page: the `split` flag (or `on`) → `SPLIT_CHUNK`, else 0. */
export const splitChunk = (on: boolean = flag('split')): number => (on ? SPLIT_CHUNK : 0)
/** A split size read from a message: a whole number of dots up to 65536, else 0 (one fill). */
export const splitFrom = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 1 << 16 ? v : 0)
