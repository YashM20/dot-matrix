/**
 * The hosted MCP endpoint's rate limits (`api/_lib/mcp-limit.ts`) on the in-memory store, plus its vercel.json
 * wiring. The server itself is tested in mcp/ (`mcp/test/http.ts`).
 *
 *   pnpm exec tsx scripts/verify/mcp-limit.ts     (also part of `pnpm verify`)
 */
import { readFileSync } from 'node:fs'
import { K } from '../../api/_lib/ledger'
import { MemoryStore } from '../../api/_lib/memory'
import { makeLimit } from '../../api/_lib/mcp-limit'
import { checker, type Assert } from '../lib/check'
import { PRODUCTION_ORIGIN } from '../lib/production'

const req = (ip: string) => new Request(`${PRODUCTION_ORIGIN}/mcp`, { method: 'POST', headers: { 'x-real-ip': ip } })

export async function mcpLimitChecks(assert: Assert) {
  let clock = Date.UTC(2026, 11, 9, 12, 0, 5)
  const now = () => clock
  const limits = { minute: 3, day: 5 }

  // per network per minute, then a new minute
  const store = new MemoryStore(now), limit = makeLimit({ store, hashKey: 'k'.repeat(32), budget: 15000, now, limits })
  const a = [await limit(req('1.2.3.4')), await limit(req('1.2.3.9')), await limit(req('1.2.3.200')), await limit(req('1.2.3.4'))]
  assert('mcp limit: a /24 shares one per-minute count', a.join() === 'ok,ok,ok,minute', a.join())
  assert('mcp limit: another network has its own count', (await limit(req('5.6.7.8'))) === 'ok')
  clock += 60_000
  // the day cap: 5 calls a day across networks; 4 counted so far (the refused one never counts)
  const b = [await limit(req('1.2.3.4')), await limit(req('9.9.9.9'))]
  assert('mcp limit: the minute resets, and the endpoint stops at its day cap', b.join() === 'ok,day', b.join())
  clock += 86_400_000
  assert('mcp limit: a new UTC day starts over', (await limit(req('9.9.9.9'))) === 'ok')

  // the likes' command budget: spent → MCP stops too, and each commit charges it
  const s2 = new MemoryStore(now), l2 = makeLimit({ store: s2, hashKey: 'k'.repeat(32), budget: 15000, now, limits })
  await l2(req('1.2.3.4'))
  const charged = Number((await s2.read([['GET', K.budget(Math.floor(clock / 1000))]]))[0] ?? 0)
  assert('mcp limit: a counted call charges the shared Upstash budget', charged > 0, `${charged} commands`)
  await s2.commit({ guards: [], ops: [], budget: { key: K.budget(Math.floor(clock / 1000)), extra: 15000, ttl: 60 } })
  assert('mcp limit: a spent likes budget refuses MCP calls', (await l2(req('1.2.3.4'))) === 'day')

  // no store or a down store: the per-instance minute limit still holds
  const l3 = makeLimit({ store: null, hashKey: '', budget: 0, now, limits })
  const c = [await l3(req('8.8.8.8')), await l3(req('8.8.8.8')), await l3(req('8.8.8.8')), await l3(req('8.8.8.8'))]
  assert('mcp limit: without a store, the in-memory minute limit holds', c.join() === 'ok,ok,ok,minute', c.join())
  const s4 = new MemoryStore(now); s4.down = true
  const l4 = makeLimit({ store: s4, hashKey: 'k'.repeat(32), budget: 15000, now, limits })
  assert('mcp limit: a down store falls back to the in-memory limit', (await l4(req('8.8.8.8'))) === 'ok')

  // no raw address in any key
  const keys = [...(store as unknown as { data: Map<string, unknown> }).data.keys()]
  assert('mcp limit: store keys hold no IP or network prefix', keys.length > 0 && !keys.some(k => /1\.2\.3|5\.6\.7|9\.9\.9/.test(k)), keys.join(' '))

  // vercel.json: /mcp reaches the function, which gets a time limit, and the deploy builds its bundle
  const v = JSON.parse(readFileSync('vercel.json', 'utf8')) as { buildCommand: string; functions?: Record<string, { maxDuration?: number }>; rewrites: { source: string; destination: string }[] }
  assert('mcp: /mcp and /mcp/ rewrite to /api/mcp', ['/mcp', '/mcp/'].every(s => v.rewrites.some(r => r.source === s && r.destination === '/api/mcp')))
  assert('mcp: api/mcp.ts has a maxDuration', (v.functions?.['api/mcp.ts']?.maxDuration ?? 0) > 0)
  assert('mcp: the Vercel build bundles the server before building the site', /^pnpm mcp:bundle && /.test(v.buildCommand), v.buildCommand)
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/verify/mcp-limit.ts')) {
  const { assert, done } = checker('mcp limit')
  await mcpLimitChecks(assert)
  done()
}
