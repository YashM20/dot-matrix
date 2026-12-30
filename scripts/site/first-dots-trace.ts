/**
 * A trace of one first-dots page (#936): where the main thread's time goes while each card warms up. Starts a CDP trace,
 * and at the end reads it back and sums the renderer main thread's self time by event name (a script's by its file
 * too) inside each card's windows, from the `fd:` marks the measurement build writes (seen to grant, warm-up, warm-up
 * end to first dots). Only the summary is kept.
 */
import type { Page } from '../lib/cdp'

const CATS = ['devtools.timeline', 'blink.user_timing', 'toplevel', 'disabled-by-default-devtools.timeline', 'v8'].join(',')
export async function traceStart(p: Page) {
  await p.cdp('Tracing.start', { transferMode: 'ReturnAsStream', traceConfig: { includedCategories: CATS.split(','), recordMode: 'recordAsMuchAsPossible' } })
}

interface Ev { name: string; ph: string; ts: number; dur?: number; pid: number; tid: number; args?: { name?: string; data?: { url?: string; functionName?: string; type?: string } } }
export interface Window { id: string; part: string; from: number; to: number }

export async function traceEnd(p: Page, windows: Window[]): Promise<Record<string, Record<string, number>>> {
  const done = new Promise<string>(res => p.on('Tracing.tracingComplete', e => res(String(e.stream))))
  await p.cdp('Tracing.end')
  const stream = await done, parts: string[] = []
  for (;;) {
    const r = (await p.cdp('IO.read', { handle: stream, size: 4 << 20 }, 60_000)).result
    parts.push(r.base64Encoded ? Buffer.from(r.data, 'base64').toString('utf8') : r.data)
    if (r.eof) break
  }
  await p.cdp('IO.close', { handle: stream })
  const raw = JSON.parse(parts.join('')), evs: Ev[] = Array.isArray(raw) ? raw : raw.traceEvents
  // the renderer main thread: the one that wrote the fd: marks
  const mark = evs.find(e => e.name.startsWith('fd:') && e.ph !== 'M')
  if (!mark) return {}
  const main = evs.filter(e => e.pid === mark.pid && e.tid === mark.tid && e.ph === 'X' && e.dur !== undefined).sort((a, b) => a.ts - b.ts || (b.dur! - a.dur!))
  // page clock: the mark's trace time against its performance.now() (read in the page)
  const at = await p.js<number | null>(`(() => { const m = performance.getEntriesByName(${JSON.stringify(mark.name)})[0]; return m ? m.startTime : null })()`)
  if (at === null) return {}
  const zero = mark.ts / 1000 - at
  // self time per event (children subtracted), as [start, end, label] spans in page ms
  const spans: [number, number, string][] = [], stack: { e: Ev; end: number; kids: number }[] = []
  const label = (e: Ev) => {
    const d = e.args?.data
    if (e.name === 'FunctionCall' || e.name === 'EvaluateScript') return `${e.name} ${(d?.url ?? '').split('/').pop()?.replace(/-[\w-]{8}\.js$/, '') ?? ''}${d?.functionName ? ' ' + d.functionName : ''}`
    if (e.name === 'EventDispatch') return `EventDispatch ${d?.type ?? ''}`
    return e.name
  }
  const close = (s: { e: Ev; end: number; kids: number }) => {
    const self = s.e.dur! - s.kids
    if (self > 0) spans.push([s.e.ts / 1000 - zero, s.end / 1000 - zero, label(s.e) + '|' + self])
  }
  for (const e of main) {
    const end = e.ts + e.dur!
    while (stack.length && stack[stack.length - 1].end <= e.ts) close(stack.pop()!)
    if (stack.length) stack[stack.length - 1].kids += e.dur!
    stack.push({ e, end, kids: 0 })
  }
  while (stack.length) close(stack.pop()!)
  const out: Record<string, Record<string, number>> = {}
  for (const w of windows) {
    const sum: Record<string, number> = {}, span = w.to - w.from
    if (!(span > 0)) continue
    for (const [a, b, l] of spans) {
      if (b <= w.from || a >= w.to) continue
      const [name, selfUs] = [l.slice(0, l.lastIndexOf('|')), Number(l.slice(l.lastIndexOf('|') + 1))]
      // an event that straddles the window counts in proportion
      const share = Math.min(1, (Math.min(b, w.to) - Math.max(a, w.from)) / Math.max(1e-6, b - a))
      sum[name] = (sum[name] ?? 0) + (selfUs / 1000) * share
    }
    const top = Object.entries(sum).sort((x, y) => y[1] - x[1]), busy = top.reduce((s, [, v]) => s + v, 0)
    out[`${w.id} ${w.part}`] = { window: Math.round(span), busy: Math.round(busy), ...Object.fromEntries(top.slice(0, 14).map(([k, v]) => [k, Math.round(v)])) }
  }
  return out
}
