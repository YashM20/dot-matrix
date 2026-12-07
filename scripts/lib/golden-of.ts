/** A card's golden hashes (`goldens/<board>.json`), one `t=…:hash` per frame; undefined when the board file has no entry. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function goldenOf(board: string, card: string): string | undefined {
  const g = JSON.parse(readFileSync(join('goldens', `${board}.json`), 'utf8')) as { presets: Record<string, Record<string, { hash: string }>> }
  const frames = g.presets[card]
  return frames && Object.entries(frames).map(([t, f]) => `${t}:${f.hash}`).join(' ')
}
