/**
 * The hosted server as it ships: build the bundle (`scripts/bundle-http.ts`) into a temp folder, import it, and
 * drive `mcpHandler().fetch` with plain `Request`s, as the Vercel function does. Covers CORS, the browser page,
 * a 2025-era client (initialize, tools/list, tools/call, resources/read), the remote caps and tool set, and the
 * limit hook (only tools/call reaches it; a refusal is a 429 JSON-RPC error with Retry-After).
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const tmp = mkdtempSync(join(tmpdir(), 'dot-mcp-http-')), out = join(tmp, 'mcp.mjs')
execFileSync(process.execPath, ['--import', 'tsx', join(root, 'scripts', 'bundle-http.ts'), out], { cwd: root, stdio: 'inherit' })
type Handler = { fetch: (r: Request) => Promise<Response> }
const { mcpHandler } = await import(pathToFileURL(out).href) as { mcpHandler: (o?: { limit?: (r: Request) => Promise<string> }) => Handler }

let failures = 0
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }

const URL_ = 'https://matrix.reactopia.me/mcp'
let id = 0
const post = (h: Handler, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) => h.fetch(new Request(URL_, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25', ...headers },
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
const modern = (h: Handler, method: string, params: Record<string, unknown> = {}) => h.fetch(new Request(URL_, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': method },
  body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {}, 'io.modelcontextprotocol/clientInfo': { name: 'http-test', version: '0' } } } }),
}))
/** The body as text and whether it ended within `ms`. A stream still open then is cancelled: on Vercel it would hold the function to its 30 s limit. */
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

try {
  let limited = 0
  const h = mcpHandler({ limit: async () => { limited++; return 'ok' } })

  const pre = await h.fetch(new Request(URL_, { method: 'OPTIONS', headers: { origin: 'https://example.com', 'access-control-request-method': 'POST' } }))
  check('OPTIONS: 204 with open CORS', pre.status === 204 && pre.headers.get('access-control-allow-origin') === '*', `${pre.status}`)

  const page = await h.fetch(new Request(URL_, { headers: { accept: 'text/html' } }))
  const pageText = await page.text()
  check('GET from a browser: a plain-text pointer to the guide', page.status === 200 && pageText.includes(URL_) && pageText.includes('/blog/mcp-server/'), `${page.status}`)

  const init = await rpc(await post(h, 'initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'http-test', version: '0' }, capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } }))
  check('initialize (2025 client, stateless)', init.result?.serverInfo?.name === 'dot-matrix' && init.result?.serverInfo?.version === '0.2.0', JSON.stringify(init.result?.serverInfo ?? init.error))

  const tools = (await rpc(await post(h, 'tools/list'))).result?.tools ?? []
  const names = tools.map((t: any) => t.name).sort().join(',')
  check('tools/list: the five hosted tools, none that write files or reach a device', names === 'describe_board,refine_card,render_card,score_card,set_agent_state', names)
  const px = tools.find((t: any) => t.name === 'render_card')?.inputSchema?.properties?.px?.maximum
  const rounds = tools.find((t: any) => t.name === 'refine_card')?.inputSchema?.properties?.rounds?.maximum
  check('tools/list: hosted caps (px ≤ 2, rounds ≤ 4)', px === 2 && rounds === 4, `px ${px}, rounds ${rounds}`)
  check('initialize and tools/list never reach the limit hook', limited === 0, `${limited}`)

  const res = await post(h, 'tools/call', { name: 'render_card', arguments: { id: 'level-03' } })
  check('tools/call answers with CORS headers', res.headers.get('access-control-allow-origin') === '*')
  const render = await rpc(res)
  const img = render.result?.content?.find((c: any) => c.type === 'image')
  check('render_card level-03: a PNG', !!img && Buffer.from(img.data, 'base64').subarray(1, 4).toString() === 'PNG', render.error?.message ?? `${img?.data?.length ?? 0} base64 chars`)
  check('tools/call passed the limit hook once', limited === 1, `${limited}`)

  const big = await rpc(await post(h, 'tools/call', { name: 'render_card', arguments: { id: 'level-03', px: 4 } }))
  check('render_card px 4 is refused by the hosted cap', !!(big.error || big.result?.isError), JSON.stringify(big.error ?? big.result?.content?.[0]).slice(0, 120))

  const state = await rpc(await post(h, 'tools/call', { name: 'set_agent_state', arguments: { state: 'awaiting-approval', label: 'deploy?' } }))
  check('set_agent_state works', state.result?.structuredContent?.stateIndex === 2, state.error?.message ?? state.result?.content?.[0]?.text)

  const view = await rpc(await post(h, 'resources/read', { uri: 'ui://dot-card/heartbeat' }))
  const c0 = view.result?.contents?.[0]
  check('resources/read: the inlined card, MCP App MIME type, hash CSP', c0?.mimeType === 'text/html;profile=mcp-app' && /script-src 'sha256-/.test(c0?.text ?? ''), `${((c0?.text?.length ?? 0) / 1024).toFixed(1)} KB`)

  const r = await rpc(await post(h, 'tools/call', { name: 'refine_card', arguments: { ir: 'sin(u * 20 + t)', rounds: 2 } }))
  check('refine_card with rounds 2', !!r.result?.structuredContent?.rounds && !r.result?.isError, r.error?.message ?? r.result?.content?.[0]?.text?.split('\n')[0])

  // the limit hook refusing
  const shut = mcpHandler({ limit: async () => 'minute' })
  const no = await post(shut, 'tools/call', { name: 'describe_board', arguments: { id: 'heartbeat' } })
  const noBody = await rpc(no)
  check('a refused tools/call: 429, Retry-After 60, a JSON-RPC error for that id', no.status === 429 && no.headers.get('retry-after') === '60' && noBody.id === id && /Too many/.test(noBody.error?.message ?? ''), `${no.status} ${JSON.stringify(noBody)}`)
  check('a refused tools/call still carries CORS', no.headers.get('access-control-allow-origin') === '*')
  const listOk = await rpc(await post(shut, 'tools/list'))
  check('tools/list is never limited', Array.isArray(listOk.result?.tools))

  const bad = await h.fetch(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' }))
  check('bad JSON: 400 parse error', bad.status === 400 && (await rpc(bad)).error?.code === -32700)
  // Nothing may hold the connection open: on Vercel an open response runs the function to maxDuration (30 s) and
  // counts as a timeout. Stateless, so no GET stream and no session to DELETE (2026-07-28 spec: 405 for both).
  for (const [method, accept] of [['GET', 'text/event-stream'], ['DELETE', 'application/json, text/event-stream']] as const) {
    const t0 = performance.now()
    const r = await h.fetch(new Request(URL_, { method, headers: { accept, 'mcp-protocol-version': '2025-11-25', 'mcp-session-id': 'none' } }))
    const s = await settle(r)
    check(`${method} (${accept}): a quick 405 with Allow: POST, nothing held open`, r.status === 405 && /\bPOST\b/.test(r.headers.get('allow') ?? '') && s.ended && performance.now() - t0 < 1000, `${r.status} allow=${r.headers.get('allow')} ${s.ended ? `${Math.round(performance.now() - t0)} ms` : 'still open after 2 s'}`)
  }
  const discover = await rpc(await modern(h, 'server/discover'))
  const caps = discover.result?.capabilities ?? {}
  check('server/discover (2026-07-28): no list-changed or subscribe bits, since a stateless instance can never send one', !!discover.result && caps.tools?.listChanged !== true && caps.resources?.listChanged !== true && caps.resources?.subscribe !== true && caps.prompts?.listChanged !== true, JSON.stringify(discover.result?.capabilities ?? discover.error))
  const listen = await settle(await modern(h, 'subscriptions/listen', { notifications: { toolsListChanged: true, resourcesListChanged: true, promptsListChanged: true } }))
  check('subscriptions/listen: acknowledged with nothing honored, then a graceful close at once (no stream held to the 30 s limit)', listen.ended && listen.took < 1000 && /notifications\/subscriptions\/acknowledged/.test(listen.text) && /"notifications":\{\}/.test(listen.text) && /"resultType":"complete"/.test(listen.text), listen.ended ? `${Math.round(listen.took)} ms: ${listen.text.replace(/\s+/g, ' ').slice(0, 160)}` : `still open after 2 s: ${listen.text.replace(/\s+/g, ' ').slice(0, 160)}`)

  const huge = await h.fetch(new Request(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'render_card', arguments: { ir: 'x'.repeat(70_000) } } }) }))
  check('a body over 64 KiB: 413 before anything runs', huge.status === 413, `${huge.status}`)
} catch (e) {
  console.error(e); failures++
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(failures ? `\n${failures} http check(s) failed` : '\nhttp checks passed')
process.exit(failures ? 1 : 0)
