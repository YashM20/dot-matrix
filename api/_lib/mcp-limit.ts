/**
 * Rate limits for the hosted MCP endpoint (`../mcp.ts`), in two tiers (`mcp/src/http.ts` decides which applies):
 *  - `any`, every request (initialize, tools/list, GET, DELETE, the browser page): `any` requests a minute per
 *    network, counted in this instance's memory only. It never reaches the store: it costs nothing, and charging an
 *    Upstash command for every initialize would spend the likes' budget on the cheapest requests.
 *  - `tool`, a POST that carries tools/call, after its `any` check: one atomic commit on the likes' Upstash store
 *    with three guards:
 *    - the network (IPv4 /24, IPv6 /64 from `x-real-ip`, HMAC-hashed with LIKE_HASH_KEY): `minute` calls a minute;
 *    - the whole endpoint: `day` calls a UTC day;
 *    - the likes' daily command budget (`K.budget`), which the commit also charges, so MCP traffic can never spend
 *      the free-tier quota that likes run on.
 * With no store (likes off, local runs) or when the store fails, a per-instance counter keeps the per-network
 * minute limit. The raw IP is never stored or logged; the in-memory counter holds the network prefix only.
 */
import { likesConfig } from './config.js'
import { hmac } from './crypto.js'
import { K } from './ledger.js'
import { IP_HEADER, networkPrefix } from './net.js'
import type { LikeStore } from './store.js'
import { UpstashStore } from './upstash.js'

export type Verdict = 'ok' | 'burst' | 'minute' | 'day'
export type LimitKind = 'any' | 'tool'
export const MCP_LIMITS = { any: 120, minute: 20, day: 800 }
const DAY_TTL = 2 * 86400

export interface LimitDeps {
  store: LikeStore | null
  hashKey: string
  /** The likes' daily command budget (`limits.budget`). */
  budget: number
  now: () => number
  limits?: Partial<typeof MCP_LIMITS>
}

/** A per-network count for the current minute, in this instance's memory: true once it passes `max`. */
function minuteCounter(max: number) {
  const local = new Map<string, { m: number; n: number }>()
  return (net: string, m: number): boolean => {
    const e = local.get(net), n = (e?.m === m ? e.n : 0) + 1
    if (local.size > 10_000) local.clear()
    local.set(net, { m, n })
    return n > max
  }
}

export function makeLimit(d: LimitDeps): (req: Request, kind?: LimitKind) => Promise<Verdict> {
  const L = { ...MCP_LIMITS, ...d.limits }
  const anyOver = minuteCounter(L.any), toolOver = minuteCounter(L.minute)
  const inMemory = (net: string, m: number): Verdict => toolOver(net, m) ? 'minute' : 'ok'
  return async (req: Request, kind: LimitKind = 'tool'): Promise<Verdict> => {
    const net = networkPrefix(req.headers.get(IP_HEADER)) ?? 'unknown'
    const s = Math.floor(d.now() / 1000), m = Math.floor(s / 60), day = Math.floor(s / 86400)
    if (kind === 'any') return anyOver(net, m) ? 'burst' : 'ok'
    if (!d.store) return inMemory(net, m)
    try {
      const who = await hmac(d.hashKey, `mcp|${net}`, 22)
      const perMin = `mcp:m:${who}:${m}`, perDay = `mcp:d:${day}`
      const res = await d.store.commit({
        guards: [{ g: 'cap', key: perMin, max: L.minute }, { g: 'cap', key: perDay, max: L.day }, { g: 'cap', key: K.budget(s), max: d.budget }],
        ops: [{ o: 'incr', key: perMin, ttl: 120 }, { o: 'incr', key: perDay, ttl: DAY_TTL }],
        budget: { key: K.budget(s), extra: 0, ttl: DAY_TTL },
      })
      return res.ok ? 'ok' : res.failed === 0 ? 'minute' : 'day'
    } catch {
      return inMemory(net, m)
    }
  }
}

/** The production limiter: the likes' Upstash store when likes are configured, otherwise in-memory only. */
export function mcpLimit(): (req: Request, kind?: LimitKind) => Promise<Verdict> {
  const cfg = likesConfig()
  return makeLimit({
    store: cfg && new UpstashStore(cfg.redis.url, cfg.redis.token),
    hashKey: cfg?.hashKey ?? '',
    budget: cfg?.limits.budget ?? 0,
    now: Date.now,
  })
}
