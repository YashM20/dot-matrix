import { byGroup, rank } from './fuzzy'
import { sortedPaletteItems, type PaletteItem } from './api'
import { warmBlurbs } from '../useBlurbs'
import { isPro } from '../../site/pro'

export const PALETTE_MAX_ROWS = 60

export type GroupedRow = ReturnType<typeof byGroup<ReturnType<typeof rank<PaletteItem>>[number]>>[number]

const emptyCache = new WeakMap<PaletteItem[], GroupedRow[]>()
let warmEmpty: GroupedRow[] | null = null
let warmPro: boolean | null = null

/** Cached empty-query grouped palette results so repeated and idle-warmed opens skip fuzzy ranking (#683). */
export function emptyPaletteResults(items: PaletteItem[]): GroupedRow[] {
  let out = emptyCache.get(items)
  if (!out) { out = byGroup(rank(items, '', PALETTE_MAX_ROWS)); emptyCache.set(items, out) }
  return out
}

/** Fast O(1) read of the pre-warmed empty-query list for frame 1 when Pro state matches (#683). */
export function peekEmptyPaletteResults(pro: boolean): GroupedRow[] | null {
  return warmPro === pro ? warmEmpty : null
}

/** Pre-computes empty-query grouped results and preloads board blurbs during idle so cold open matches warm (#683). */
export function warmPaletteView() {
  const pro = isPro()
  warmEmpty = emptyPaletteResults(sortedPaletteItems(undefined, pro))
  warmPro = pro
  warmBlurbs()
}

let stylesWarmed = false
/**
 * Pre-warms Blink style-matching, font shaping and UA dialog/input caches once during idle (#683). The hidden host is
 * styled and laid out by the next frame, with whatever else the page has pending, and removed the frame after. Reading
 * its size here forced that layout inside the idle callback instead: on a category page still building its rows, a
 * 76 to 94 ms forced layout at 4x CPU, the longest wait a tap had there (#794).
 */
export function warmDialogStyles() {
  if (stylesWarmed || typeof document === 'undefined' || !document.body) return
  stylesWarmed = true
  const host = document.createElement('div')
  host.className = 'warm-probe'
  host.setAttribute('aria-hidden', 'true')
  host.inert = true
  const pal = document.createElement('dialog')
  pal.open = true
  pal.className = 'pal-backdrop'
  const box = document.createElement('div')
  box.className = 'pal'
  const field = document.createElement('div')
  field.className = 'pal-field'
  const prompt = document.createElement('span')
  prompt.className = 'pal-prompt'
  prompt.textContent = 'Ctrl K'
  const input = document.createElement('input')
  input.className = 'pal-input'
  const cancel = document.createElement('button')
  cancel.className = 'pal-cancel'
  cancel.textContent = 'CANCEL'
  const list = document.createElement('div')
  list.className = 'pal-list pal-list--growing'
  const sec = document.createElement('div')
  sec.className = 'pal-sec'
  const palHead = document.createElement('div')
  palHead.className = 'pal-head'
  palHead.textContent = 'Boards'
  const item = document.createElement('div')
  item.className = 'pal-item pal-item--sel'
  const main = document.createElement('span')
  main.className = 'pal-main'
  const txt = document.createElement('span')
  txt.className = 'pal-text'
  txt.textContent = 'A'
  main.append(txt)
  item.append(main)
  sec.append(palHead, item)
  field.append(prompt, input, cancel)
  list.append(sec)
  box.append(field, list)
  pal.append(box)
  const sheet = document.createElement('dialog')
  sheet.open = true
  sheet.className = 'sheet help-sheet'
  const panel = document.createElement('div')
  panel.className = 'sheet-panel'
  const head = document.createElement('header')
  head.className = 'sheet-head'
  const done = document.createElement('button')
  done.className = 'sheet-done'
  done.textContent = 'DONE'
  const grid = document.createElement('div')
  grid.className = 'tools-grid'
  const pro = document.createElement('button')
  pro.className = 'tool-pro'
  pro.textContent = 'PRO'
  head.append(done)
  grid.append(pro)
  panel.append(head, grid)
  sheet.append(panel)
  host.append(pal, sheet)
  document.body.append(host)
  requestAnimationFrame(() => requestAnimationFrame(() => host.remove()))
}
