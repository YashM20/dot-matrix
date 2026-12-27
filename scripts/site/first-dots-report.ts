/**
 * The first-dots probe's report (#919, ./first-dots.ts): per CPU rate the spread of every card's wait from on screen
 * to first dots, the 15 longest, and per board the page's own blank time (navigation to the first drawn dots). In A/B
 * mode each figure shows main (base) and the branch (head) side by side, the median over the runs of each card.
 * Markdown to the log and the job summary; the JSON keeps every row.
 */
import { appendFileSync, readFileSync } from 'node:fs'

export interface Side { name: 'base' | 'head'; url: string }
export interface Wait {
  board: string; id: string; rate: number; side: Side['name']; run: number
  /** On screen to first dots (null: still blank after the probe's wait). */
  ms: number | null
  /** Since the navigation: the card's drawing area mounted, and its first dots. */
  mount: number | null; drawn: number | null
}
interface Options { boards: number; cards: number; rates: number[]; ab: boolean; stepMs: number }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN }
const q = (xs: number[], f: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(f * (s.length - 1))] : NaN }
export function cpu() { try { return /model name\s*:\s*(.+)/.exec(readFileSync('/proc/cpuinfo', 'utf8'))?.[1] ?? '?' } catch { return '?' } }

export function report(waits: Wait[], o: Options) {
  const BLANK = 1e9, fmt = (ms: number) => (!Number.isFinite(ms) ? '-' : ms >= BLANK ? `> ${o.stepMs}` : String(Math.round(ms)))
  const sides: Side['name'][] = o.ab ? ['base', 'head'] : ['head']
  const label = (s: Side['name']) => (o.ab ? (s === 'base' ? 'main' : 'branch') : 'ms')
  const lines = [`### Blank time per card: on screen to first dots (#919)`, '',
    `CPU: ${cpu()}. ${o.boards} boards${o.cards ? ` and ${o.cards} card pages` : ''}, 1280 x 800, a screen at a time.${o.ab ? ' A/B on this runner: main, then the branch (the other way round on odd runs); each figure is the median over the runs.' : ''}`, '']
  /** Per card (and page kind), per side: the median wait over the runs. */
  const per = (rate: number, own: boolean) => {
    const m = new Map<string, { id: string; board: string; v: Partial<Record<Side['name'], number>> }>()
    for (const s of sides) {
      const groups = new Map<string, Wait[]>()
      for (const w of waits) if (w.rate === rate && w.side === s && (w.board === '(own page)') === own) groups.set(`${w.board}|${w.id}`, [...(groups.get(`${w.board}|${w.id}`) ?? []), w])
      for (const [k, ws] of groups) {
        const e = m.get(k) ?? { id: ws[0].id, board: ws[0].board, v: {} }
        e.v[s] = median(ws.map(w => w.ms ?? BLANK)); m.set(k, e)
      }
    }
    return [...m.values()]
  }
  for (const rate of o.rates) {
    const cards = per(rate, false)
    if (cards.length) {
      for (const s of sides) {
        const ms = cards.map(c => c.v[s]).filter((v): v is number => v !== undefined)
        lines.push(`**${rate}x CPU, ${o.ab ? label(s) : 'boards'}**: ${ms.length} cards, median ${fmt(median(ms))} ms, p75 ${fmt(q(ms, .75))}, p90 ${fmt(q(ms, .9))}, ${ms.filter(m => m > 300).length} over 300 ms, ${ms.filter(m => m > 1000).length} over 1 s`)
      }
      lines.push('', `| # | card | board |${sides.map(s => ` ${label(s)} |`).join('')}`, `|---:|---|---|${sides.map(() => '---:|').join('')}`)
      const key = (c: (typeof cards)[number]) => Math.max(...sides.map(s => c.v[s] ?? 0))
      cards.sort((a, b) => key(b) - key(a)).slice(0, 15).forEach((c, k) => lines.push(`| ${k + 1} | ${c.id} | ${c.board} |${sides.map(s => ` ${fmt(c.v[s] ?? NaN)} |`).join('')}`))
      lines.push('')
    }
    const own = per(rate, true)
    if (own.length) {
      lines.push(`**${rate}x CPU, each card on its own page** (on screen to first dots):`, '', `| card |${sides.map(s => ` ${label(s)} |`).join('')}`, `|---|${sides.map(() => '---:|').join('')}`)
      for (const c of own) lines.push(`| ${c.id} |${sides.map(s => ` ${fmt(c.v[s] ?? NaN)} |`).join('')}`)
      lines.push('')
    }
    // the page's own blank time: navigation to the first card's area, and to the first dots on the page
    const boards = [...new Set(waits.filter(w => w.rate === rate && w.board !== '(own page)').map(w => w.board))]
    const page = boards.map(b => {
      const v: Partial<Record<Side['name'], [number, number]>> = {}
      for (const s of sides) {
        const runs = [...new Set(waits.filter(w => w.board === b && w.side === s).map(w => w.run))]
        const firsts = runs.map(r => { const ws = waits.filter(w => w.board === b && w.side === s && w.run === r && w.rate === rate); return [Math.min(...ws.map(w => w.mount ?? BLANK)), Math.min(...ws.map(w => w.drawn ?? BLANK))] })
        if (firsts.length) v[s] = [median(firsts.map(f => f[0])), median(firsts.map(f => f[1]))]
      }
      return { b, v }
    }).sort((x, y) => (y.v[sides[0]]?.[1] ?? 0) - (x.v[sides[0]]?.[1] ?? 0))
    if (page.length > 1 || boards.includes('tree')) {
      lines.push(`**${rate}x CPU, page blank time** (navigation to the first card's area / to the first dots, ms), longest first:`, '', `| board |${sides.map(s => ` ${label(s)} |`).join('')}`, `|---|${sides.map(() => '---:|').join('')}`)
      for (const { b, v } of page.slice(0, 10)) lines.push(`| ${b} |${sides.map(s => ` ${fmt(v[s]?.[0] ?? NaN)} / ${fmt(v[s]?.[1] ?? NaN)} |`).join('')}`)
      lines.push('')
    }
  }
  const md = lines.join('\n')
  console.log(md)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
  return { md, json: { cpu: cpu(), ...o, waits } }
}
