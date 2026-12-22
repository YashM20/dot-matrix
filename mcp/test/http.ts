/**
 * The hosted server as it ships: build the bundle (`scripts/bundle-http.ts`) into a temp folder, import it, and
 * drive `mcpHandler().fetch` with plain `Request`s, as the Vercel function does. Covers CORS, the browser page and
 * its cache header, a 2025-era client (initialize, tools/list, tools/call, resources/read), the remote caps and
 * tool set, the limit hook (`any` on every request, `tool` on tools/call; a refusal is a 429 JSON-RPC error with
 * Retry-After), the body, batch and argument caps, the per-request deadline, and the log lines.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const tmp = mkdtempSync(join(tmpdir(), 'dot-mcp-http-')), out = join(tmp, 'mcp.mjs')
execFileSync(process.execPath, ['--import', 'tsx', join(root, 'scripts', 'bundle-http.ts'), out], { cwd: root, stdio: 'inherit' })
type Handler = { fetch: (r: Request) => Promise<Response> }
type Line = Record<string, unknown>
interface Opts {
  limit?: (r: Request, kind: string) => Promise<string>
  deadline?: { tool?: number; other?: number }
  log?: (line: Line) => void
  extend?: (server: any) => void
}
const { mcpHandler, DEADLINE_MS, MAX_BATCH } = await import(pathToFileURL(out).href) as { mcpHandler: (o?: Opts) => Handler; DEADLINE_MS: { tool: number; other: number }; MAX_BATCH: number }

let failures = 0
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }

const URL_ = 'https://matrix.reactopia.me/mcp'
const IP = '203.0.113.77'
let id = 0
const post = (h: Handler, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) => h.fetch(new Request(URL_, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25', 'x-real-ip': IP, ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
}))
/** The JSON-RPC message of a response, whether it came as JSON or as one SSE event. */
async function rpc(res: Response): Promise<Record<string, any>> {
  const text = await res.text()
  if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) {
    const data = text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).filter(Boolean)
    return JSON.parse(data[data.length - 1] ?? '{}')
  }
  return JSON.parse(text || '{}')
}
/** A 2026-07-28 request: the version header, the Mcp-Method header and the per-request `_meta` envelope. */
const modern = (h: Handler, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) => h.fetch(new Request(URL_, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {}, 'io.modelcontextprotocol/clientInfo': { name: 'http-test', version: '0' } } } }),
}))
/** The body as text and whether it ended within `ms`. A stream still open then is cancelled: on Vercel it would hold the function to its time limit. */
async function settle(res: Response, ms = 2000): Promise<{ text: string; ended: boolean; took: number }> {
  const t0 = performance.now(), reader = res.body?.getReader()
  let text = ''
  if (!reader) return { text, ended: true, took: 0 }
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const r = await Promise.race([reader.read(), new Promise<null>(ok => { timer = setTimeout(() => ok(null), Math.max(0, t0 + ms - performance.now())) })]).finally(() => clearTimeout(timer))
    if (r === null) { await reader.cancel(); return { text, ended: false, took: performance.now() - t0 } }
    if (r.done) return { text, ended: true, took: performance.now() - t0 }
    text += new TextDecoder().decode(r.value)
  }
}
const lines: Line[] = []
const log = (l: Line) => { lines.push(l) }

try {
  const kinds: string[] = []
  const h = mcpHandler({ limit: async (_r, k) => { kinds.push(k); return 'ok' }, log })

  const pre = await h.fetch(new Request(URL_, { method: 'OPTIONS', headers: { origin: 'https://example.com', 'access-control-request-method': 'POST' } }))
  check('OPTIONS: 204 with open CORS, and no limit check', pre.status === 204 && pre.headers.get('access-control-allow-origin') === '*' && kinds.length === 0, `${pre.status} ${kinds.join()}`)

  const page = await h.fetch(new Request(URL_, { headers: { accept: 'text/html' } }))
  const pageText = await page.text()
  check('GET from a browser: a plain-text pointer to the guide', page.status === 200 && pageText.includes(URL_) && pageText.includes('/blog/mcp-server/'), `${page.status}`)
  const cc = page.headers.get('cache-control') ?? ''
  check('GET from a browser: the CDN may keep it (s-maxage), varied on Accept', /s-maxage=\d+/.test(cc) && /public/.test(cc) && /accept/i.test(page.headers.get('vary') ?? ''), `${cc}; vary ${page.headers.get('vary')}`)

  const init = await rpc(await post(h, 'initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'http-test', version: '0' }, capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } }))
  check('initialize (2025 client, stateless)', init.result?.serverInfo?.name === 'dot-matrix' && init.result?.serverInfo?.version === '0.2.0', JSON.stringify(init.result?.serverInfo ?? init.error))

  const listRes = await post(h, 'tools/list')
  check('a POST answer carries no CDN cache header', !/s-maxage/.test(listRes.headers.get('cache-control') ?? ''), listRes.headers.get('cache-control') ?? 'none')
  const tools = (await rpc(listRes)).result?.tools ?? []
  const names = tools.map((t: any) => t.name).sort().join(',')
  check('tools/list: the five hosted tools, none that write files or reach a device', names === 'describe_board,refine_card,render_card,score_card,set_agent_state', names)
  const prop = (tool: string, p: string) => tools.find((t: any) => t.name === tool)?.inputSchema?.properties?.[p]
  check('tools/list: hosted caps (px ≤ 2, rounds ≤ 4)', prop('render_card', 'px')?.maximum === 2 && prop('refine_card', 'rounds')?.maximum === 4, `px ${prop('render_card', 'px')?.maximum}, rounds ${prop('refine_card', 'rounds')?.maximum}`)
  check('tools/list: string arguments are capped (ids 64, IR 4096, feedback 2000)', prop('describe_board', 'id')?.maxLength === 64 && prop('render_card', 'id')?.maxLength === 64 && prop('render_card', 'ir')?.maxLength === 4096 && prop('refine_card', 'feedback')?.maxLength === 2000, JSON.stringify([prop('describe_board', 'id')?.maxLength, prop('render_card', 'id')?.maxLength, prop('render_card', 'ir')?.maxLength, prop('refine_card', 'feedback')?.maxLength]))
  check('the browser page, initialize and tools/list each meet the any limit, never the tool-call one', kinds.join() === 'any,any,any', kinds.join())

  kinds.length = 0
  const res = await post(h, 'tools/call', { name: 'render_card', arguments: { id: 'level-03' } })
  check('tools/call answers with CORS headers', res.headers.get('access-control-allow-origin') === '*')
  const render = await rpc(res)
  const img = render.result?.content?.find((c: any) => c.type === 'image')
  check('render_card level-03: a PNG, inside the default deadline', !!img && Buffer.from(img.data, 'base64').subarray(1, 4).toString() === 'PNG', render.error?.message ?? `${img?.data?.length ?? 0} base64 chars`)
  check('tools/call meets the any limit, then the tool-call limit', kinds.join() === 'any,tool', kinds.join())

  const big = await rpc(await post(h, 'tools/call', { name: 'render_card', arguments: { id: 'level-03', px: 4 } }))
  check('render_card px 4 is refused by the hosted cap', !!(big.error || big.result?.isError), JSON.stringify(big.error ?? big.result?.content?.[0]).slice(0, 120))
  const longId = await rpc(await post(h, 'tools/call', { name: 'describe_board', arguments: { id: 'x'.repeat(65) } }))
  check('describe_board with a 65-character id is refused', !!(longId.error || longId.result?.isError), JSON.stringify(longId.error ?? longId.result?.content?.[0]).slice(0, 120))
  const manyKeys = await rpc(await post(h, 'tools/call', { name: 'score_card', arguments: { ir: 'u', data: Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`k${i}`, i])) } }))
  check('score_card with 33 data keys is refused (at most 32)', !!(manyKeys.error || manyKeys.result?.isError), JSON.stringify(manyKeys.error ?? manyKeys.result?.content?.[0]).slice(0, 120))

  const state = await rpc(await post(h, 'tools/call', { name: 'set_agent_state', arguments: { state: 'awaiting-approval', label: 'deploy?' } }))
  check('set_agent_state works', state.result?.structuredContent?.stateIndex === 2, state.error?.message ?? state.result?.content?.[0]?.text)

  const view = await rpc(await post(h, 'resources/read', { uri: 'ui://dot-card/heartbeat' }))
  const c0 = view.result?.contents?.[0]
  check('resources/read: the inlined card, MCP App MIME type, hash CSP', c0?.mimeType === 'text/html;profile=mcp-app' && /script-src 'sha256-/.test(c0?.text ?? ''), `${((c0?.text?.length ?? 0) / 1024).toFixed(1)} KB`)

  const r = await rpc(await post(h, 'tools/call', { name: 'refine_card', arguments: { ir: 'sin(u * 20 + t)', rounds: 2 } }))
  check('refine_card with rounds 2', !!r.result?.structuredContent?.rounds && !r.result?.isError, r.error?.message ?? r.result?.content?.[0]?.text?.split('\n')[0])

  // the tool-call limit refusing
  lines.length = 0
  const shut = mcpHandler({ limit: async (_r, k) => k === 'tool' ? 'minute' : 'ok', log })
  const no = await post(shut, 'tools/call', { name: 'describe_board', arguments: { id: 'heartbeat' } })
  const noBody = await rpc(no)
  check('a refused tools/call: 429, Retry-After 60, a JSON-RPC error for that id', no.status === 429 && no.headers.get('retry-after') === '60' && noBody.id === id && /Too many tool calls/.test(noBody.error?.message ?? ''), `${no.status} ${JSON.stringify(noBody)}`)
  check('a refused tools/call still carries CORS', no.headers.get('access-control-allow-origin') === '*')
  const listOk = await rpc(await post(shut, 'tools/list'))
  check('tools/list never meets the tool-call limit', Array.isArray(listOk.result?.tools))
  const dayShut = mcpHandler({ limit: async (_r, k) => k === 'tool' ? 'day' : 'ok', log })
  const day = await post(dayShut, 'tools/call', { name: 'describe_board', arguments: { id: 'heartbeat' } })
  check('a spent day: 429 with Retry-After 3600', day.status === 429 && day.headers.get('retry-after') === '3600', `${day.status} ${day.headers.get('retry-after')}`)

  // the every-request limit refusing: initialize, GET and DELETE too
  const busy = mcpHandler({ limit: async (_r, k) => k === 'any' ? 'burst' : 'ok', log })
  for (const [label, go] of [
    ['initialize', () => post(busy, 'initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'http-test', version: '0' }, capabilities: {} })],
    ['tools/list', () => post(busy, 'tools/list')],
    ['GET', () => busy.fetch(new Request(URL_, { headers: { accept: 'text/event-stream', 'x-real-ip': IP } }))],
    ['DELETE', () => busy.fetch(new Request(URL_, { method: 'DELETE', headers: { 'x-real-ip': IP } }))],
  ] as const) {
    const res = await go()
    const body = await rpc(res)
    check(`over the every-request limit, ${label}: 429, Retry-After 60, a JSON-RPC error`, res.status === 429 && res.headers.get('retry-after') === '60' && /Too many requests/.test(body.error?.message ?? '') && res.headers.get('access-control-allow-origin') === '*', `${res.status} ${JSON.stringify(body)}`)
  }

  const bad = await h.fetch(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' }))
  check('bad JSON: 400 parse error', bad.status === 400 && (await rpc(bad)).error?.code === -32700)
  const batch = (n: number) => h.fetch(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-03-26' }, body: JSON.stringify(Array.from({ length: n }, () => ({ jsonrpc: '2.0', id: ++id, method: 'tools/list' }))) }))
  const tooMany = await batch(MAX_BATCH + 1)
  check(`a batch of ${MAX_BATCH + 1}: 400 before any server exists (cap ${MAX_BATCH})`, tooMany.status === 400 && /Batch over/.test((await rpc(tooMany)).error?.message ?? ''), `${tooMany.status}`)
  const huge = await h.fetch(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'render_card', arguments: { ir: 'x'.repeat(70_000) } } }) }))
  check('a body over 64 KiB: 413 before anything runs', huge.status === 413, `${huge.status}`)

  // Nothing may hold the connection open: on Vercel an open response runs the function to maxDuration and
  // counts as a timeout. Stateless, so no GET stream and no session to DELETE (2026-07-28 spec: 405 for both).
  for (const [method, accept] of [['GET', 'text/event-stream'], ['DELETE', 'application/json, text/event-stream']] as const) {
    const t0 = performance.now()
    const r = await h.fetch(new Request(URL_, { method, headers: { accept, 'mcp-protocol-version': '2025-11-25', 'mcp-session-id': 'none' } }))
    const s = await settle(r)
    check(`${method} (${accept}): a quick 405 with Allow: POST, nothing held open, nothing cached`, r.status === 405 && /\bPOST\b/.test(r.headers.get('allow') ?? '') && s.ended && performance.now() - t0 < 1000 && !/s-maxage/.test(r.headers.get('cache-control') ?? ''), `${r.status} allow=${r.headers.get('allow')} ${s.ended ? `${Math.round(performance.now() - t0)} ms` : 'still open after 2 s'}`)
  }
  const discover = await rpc(await modern(h, 'server/discover'))
  const caps = discover.result?.capabilities ?? {}
  check('server/discover (2026-07-28): no list-changed or subscribe bits, since a stateless instance can never send one', !!discover.result && caps.tools?.listChanged !== true && caps.resources?.listChanged !== true && caps.resources?.subscribe !== true && caps.prompts?.listChanged !== true, JSON.stringify(discover.result?.capabilities ?? discover.error))
  const listen = await settle(await modern(h, 'subscriptions/listen', { notifications: { toolsListChanged: true, resourcesListChanged: true, promptsListChanged: true } }))
  check('subscriptions/listen: acknowledged with nothing honored, then a graceful close at once (no stream held open)', listen.ended && listen.took < 1000 && /notifications\/subscriptions\/acknowledged/.test(listen.text) && /"notifications":\{\}/.test(listen.text) && /"resultType":"complete"/.test(listen.text), listen.ended ? `${Math.round(listen.took)} ms: ${listen.text.replace(/\s+/g, ' ').slice(0, 160)}` : `still open after 2 s: ${listen.text.replace(/\s+/g, ' ').slice(0, 160)}`)

  // the deadline: a tool and a resource that never finish on their own, under short test deadlines
  const aborted: string[] = []
  const wait = (signal: AbortSignal, what: string) => new Promise<void>(ok => {
    const t = setTimeout(ok, 5000)
    signal.addEventListener('abort', () => { aborted.push(what); clearTimeout(t); ok() }, { once: true })
  })
  const slow = mcpHandler({
    deadline: { tool: 300, other: 200 }, log,
    extend: s => {
      s.registerTool('slow', { description: 'waits for its signal' }, async (ctx: any) => { await wait(ctx.mcpReq.signal, 'tool'); return { content: [{ type: 'text', text: 'late' }] } })
      s.registerResource('slow', 'test://slow', { mimeType: 'text/plain' }, async (uri: URL, ctx: any) => { await wait(ctx.mcpReq.signal, 'resource'); return { contents: [{ uri: uri.href, text: 'late' }] } })
    },
  })
  lines.length = 0
  for (const [label, go, ms] of [
    ['tools/call, 2025 client (SSE answer)', () => post(slow, 'tools/call', { name: 'slow', arguments: {} }), 300],
    ['tools/call, 2026-07-28 client', () => modern(slow, 'tools/call', { name: 'slow', arguments: {} }, { 'mcp-name': 'slow' }), 300],
    ['resources/read, 2025 client', () => post(slow, 'resources/read', { uri: 'test://slow' }), 200],
  ] as const) {
    const before = aborted.length, t0 = performance.now(), want = id + 1
    const res = await go()
    const s = await settle(res, 3000)
    const took = performance.now() - t0
    const data = s.text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).filter(Boolean)
    let msg: any = {}
    try { msg = JSON.parse(data.length ? data[data.length - 1]! : s.text || '{}') } catch {}
    check(`deadline, ${label}: a JSON-RPC timeout error for that id after ~${ms} ms, and the work aborted`, s.ended && took < ms + 700 && msg.id === want && msg.error?.code === -32001 && aborted.length === before + 1, `${Math.round(took)} ms, ${res.status}, aborted ${aborted.slice(before).join() || 'none'}: ${s.text.replace(/\s+/g, ' ').slice(0, 140)}`)
  }
  const timeouts = lines.filter(l => l.event === 'timeout')
  check('each timeout logs one line: event, reason, method, status, ms', timeouts.length === 3 && timeouts.every(l => l.reason === 'deadline' && typeof l.ms === 'number') && timeouts.map(l => l.method).join() === 'tools/call,tools/call,resources/read', JSON.stringify(timeouts))
  const fast = await rpc(await post(slow, 'tools/call', { name: 'set_agent_state', arguments: { state: 'done' } }))
  check('a quick tool under the same short deadline still answers', fast.result?.structuredContent?.state === 'done', JSON.stringify(fast.error ?? fast.result?.content?.[0]))

  // the log lines: one per refusal, the same five fields, nothing from the body or the address
  lines.length = 0
  await post(shut, 'tools/call', { name: 'describe_board', arguments: { id: 'secret-board-name' } })
  await busy.fetch(new Request(URL_, { method: 'DELETE', headers: { 'x-real-ip': IP } }))
  const logged = mcpHandler({ log })
  await logged.fetch(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': IP }, body: '{nope secret-body' }))
  await logged.fetch(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(70_000) }))
  const all = JSON.stringify(lines)
  check('refusals log one line each: tool limit, every-request limit, parse, body', lines.map(l => `${l.event}:${l.reason}:${l.method}:${l.status}`).join() === 'refused:minute:tools/call:429,refused:burst:DELETE:429,refused:parse:POST:400,refused:body:POST:413', lines.map(l => `${l.event}:${l.reason}:${l.method}:${l.status}`).join())
  check('log lines hold only event, reason, method, status and ms: no body, no address', lines.every(l => Object.keys(l).sort().join() === 'event,method,ms,reason,status') && !/203\.0\.113|secret/.test(all), all.slice(0, 200))
  const warn = console.warn, printed: string[] = []
  console.warn = (...a: unknown[]) => { printed.push(a.map(String).join(' ')) }
  try { await mcpHandler().fetch(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })) } finally { console.warn = warn }
  let line: Line = {}
  try { line = JSON.parse(printed[0] ?? '{}') } catch {}
  check('by default a refusal is one JSON line on stderr, tagged mcp', printed.length === 1 && line.mcp === 'refused' && line.reason === 'parse' && line.status === 400, printed.join(' | '))

  // the function's own limit sits just above the tool deadline, so a stuck call can't run long
  const v = JSON.parse(readFileSync(join(root, '..', 'vercel.json'), 'utf8')) as { functions?: Record<string, { maxDuration?: number }> }
  const max = (v.functions?.['api/mcp.ts']?.maxDuration ?? 0) * 1000
  check(`vercel.json maxDuration (${max / 1000} s) is above the tool deadline (${DEADLINE_MS.tool / 1000} s) by at most 5 s`, max > DEADLINE_MS.tool && max <= DEADLINE_MS.tool + 5000 && DEADLINE_MS.other < DEADLINE_MS.tool)
} catch (e) {
  console.error(e); failures++
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(failures ? `\n${failures} http check(s) failed` : '\nhttp checks passed')
process.exit(failures ? 1 : 0)
