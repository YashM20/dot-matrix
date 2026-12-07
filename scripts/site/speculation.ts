/**
 * Speculation Rules check (#347). `vercel.json` sends every page a `Speculation-Rules` header that names
 * `/speculation-rules.json`, so Chromium prefetches the full-document pages (blog, about, privacy, terms) on hover with
 * `moderate` eagerness. A header keeps the strict `script-src` CSP as it is: an inline rules script would need a hash.
 * This checks, with no browser:
 *  - the rules file parses as JSON and holds prefetch rules only (a prerender would boot the board app: likes, analytics
 *    and WebGL for a page nobody opened), each a `document` rule with `moderate` eagerness;
 *  - every page gets the header, quoted as a structured string, and the file is served as
 *    `application/speculationrules+json`;
 *  - the rules, run against sample links, prefetch the document pages and skip the rest: the API, the registry, the
 *    analytics proxy, card pages (the runtime prefetch, src/site/prefetch.ts, loads their chunk), the lab, any link with a
 *    query (flags, MAKE, remix, share), boards, and ABOUT inside the app, which opens in place and loads no document.
 *
 *   npx tsx scripts/site/speculation.ts [--dir <public|dist>]   → exit 1 on a failure (perf-check.ts runs it on dist/)
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checker, type Assert } from '../lib/check'
import { sourceRegex } from '../lib/vercel-source'

export const RULES_PATH = '/speculation-rules.json'
const BASE = 'https://matrix.test/light/'

type Where = { and?: Where[]; or?: Where[]; not?: Where; href_matches?: string | string[]; selector_matches?: string | string[] }
interface Rule { source?: string; eagerness?: string; where?: Where }
/** A sample link: its href, and whether it sits in the app's root (`#root`, where ABOUT and boards open in place). */
interface Link { href: string; inApp?: boolean }

/** The selectors the rules use, as predicates on a sample link. A new selector needs a line here. */
const SELECTORS: Record<string, (l: Link) => boolean> = {
  '#root a': l => !!l.inApp,
  'a[href*="?"]': l => l.href.includes('?'),
}

const list = (v: string | string[]) => (Array.isArray(v) ? v : [v])
/** The `where` predicate, as Chromium reads it (URLPattern for `href_matches`, relative to the page). */
export function matches(w: Where, l: Link, unknown: Set<string>): boolean {
  if (w.and) return w.and.every(x => matches(x, l, unknown))
  if (w.or) return w.or.some(x => matches(x, l, unknown))
  if (w.not) return !matches(w.not, l, unknown)
  if (w.href_matches) return list(w.href_matches).some(p => new URLPattern(p, BASE).test(new URL(l.href, BASE)))
  if (w.selector_matches) return list(w.selector_matches).some(s => { const f = SELECTORS[s]; if (!f) unknown.add(s); return !!f?.(l) })
  return true
}

const PREFETCH: Link[] = ['/blog', '/blog/', '/blog/dot-matrix-essay/', '/blog/#guides', '/privacy', '/privacy/#likes', '/terms', '/terms/', '/about/']
  .map((href): Link => ({ href })).concat([{ href: '/blog/', inApp: true }, { href: '/privacy', inApp: true }])
const SKIP: Link[] = [
  { href: '/about/', inApp: true }, { href: '/about', inApp: true },
  ...['/api/likes', '/api/likes/cron', '/r/matrix-core.json', '/ingest/e', '/widget/clock/', '/lab/', '/', '/light/', '/ab12cd34',
    '/?make', '/?make=compose', '/light/?remix=1', '/?tab=studio', '/light/?d=abc', '/blog/?flags=x', '/about/?x=1'].map(href => ({ href })),
]

export function checkSpeculation(assert: Assert, dir: string) {
  const file = join(dir, RULES_PATH.slice(1))
  let rules: { prefetch?: Rule[]; prerender?: unknown } | undefined
  try { rules = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { rules = undefined; assert(`speculation: ${file} exists and parses as JSON`, false, String(e)) }
  if (!rules) return
  assert(`speculation: ${file} parses as JSON`, true)
  const prefetch = rules.prefetch ?? []
  assert('speculation: prefetch rules only (no prerender, which would boot the board app)', prefetch.length > 0 && Object.keys(rules).every(k => k === 'prefetch'), Object.keys(rules).join(', '))
  assert('speculation: every rule is a document rule with moderate eagerness', prefetch.every(r => r.source === 'document' && r.eagerness === 'moderate' && !!r.where))

  // the header (vercel.json): every page names the rules file, and the file has the content type Chromium requires
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] }
  const header = (path: string, key: string) => vercel.headers.filter(b => sourceRegex(b.source).test(path)).flatMap(b => b.headers).filter(h => h.key.toLowerCase() === key).map(h => h.value)
  const pages = ['/', '/light/', '/widget/clock/', '/about/', '/blog/', '/blog/dot-matrix-essay/', '/privacy', '/terms', '/no/such/page']
  const off = pages.filter(p => header(p, 'speculation-rules').join() !== `"${RULES_PATH}"`)
  assert(`speculation: every page gets the header Speculation-Rules: "${RULES_PATH}"`, !off.length, off.join(', '))
  const type = header(RULES_PATH, 'content-type')
  assert('speculation: the rules file is served as application/speculationrules+json', type.length === 1 && type[0] === 'application/speculationrules+json', type.join(', ') || 'no Content-Type')

  // the rules themselves, on sample links
  const unknown = new Set<string>()
  const hit = (l: Link) => prefetch.some(r => matches(r.where ?? {}, l, unknown))
  const name = (l: Link) => `${l.href}${l.inApp ? ' (in the app)' : ''}`
  const missed = PREFETCH.filter(l => !hit(l)), extra = SKIP.filter(hit)
  assert('speculation: the blog, about, privacy and terms links prefetch', !missed.length, missed.map(name).join(', ') || `${PREFETCH.length} links`)
  assert('speculation: no rule prefetches the API, registry, card pages, the lab, boards, query links or the in-app ABOUT', !extra.length, extra.map(name).join(', ') || `${SKIP.length} links`)
  assert('speculation: the rules use only selectors this check knows', !unknown.size, [...unknown].join(', '))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/site/speculation.ts')) {
  const argv = process.argv.slice(2)
  const dir = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1] : 'public'
  const { assert, done } = checker('speculation')
  if (!existsSync(dir)) assert(`speculation: ${dir}/ exists`, false)
  else checkSpeculation(assert, dir)
  done('speculation checks passed')
}
