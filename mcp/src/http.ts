/**
 * The hosted MCP endpoint (https://matrix.reactopia.me/mcp, served by `api/mcp.ts` from the bundle that
 * `scripts/bundle-http.ts` builds). Streamable HTTP, stateless: every request gets a fresh
 * `createServer({ remote: true })`. The SDK's `createMcpHandler` serves 2026-07-28 clients and, through its
 * stateless fallback, 2025-era ones. GET and DELETE get the SDK's 405 with `Allow: POST` (no stream, no session).
 *
 * Around the SDK handler this adds, in order:
 *  - open CORS (no cookies, no auth, so `*` is safe), for browser-based clients and inspectors;
 *  - the `limit` hook on every request but a preflight (`any`), and again on a POST carrying tools/call (`tool`);
 *  - a body cap, a batch cap and one JSON parse, all before any server instance exists;
 *  - a deadline per request (`DEADLINE_MS`): past it the work is aborted and the client gets a JSON-RPC error,
 *    well before the function's own limit (vercel.json `maxDuration`);
 *  - a short plain-text answer for a person who opens the URL in a browser, cacheable on the CDN;
 *  - one JSON log line per refused or timed-out request: why, the method, the status. No body, no address.
 * The SDK has no request timeout of its own; aborting the request is what cancels a handler (`ctx.mcpReq.signal`).
 * A tool that computes without ever awaiting can't be interrupted by a timer: maxDuration stays the backstop there.
 */
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server'
import { createServer } from './server'

/** `ok`, or why a request was refused: too many requests or tool calls from this network, or the day is spent. */
export type Verdict = 'ok' | 'burst' | 'minute' | 'day'
/** `any`: every request. `tool`: a POST that carries tools/call, after its `any` check. */
export type LimitKind = 'any' | 'tool'
export type Limit = (req: Request, kind: LimitKind) => Promise<Verdict>
export interface LogLine { event: 'refused' | 'timeout'; reason: string; method: string; status: number; ms: number }

/** How long one request may run: a tool call, and everything else. vercel.json's maxDuration sits just above. */
export const DEADLINE_MS = { tool: 9000, other: 3000 }
/** Most messages in one JSON-RPC batch (2025-03-26 clients may batch; later revisions never do). */
export const MAX_BATCH = 8

export interface HttpOptions {
  viewHtml: () => string
  /** Called per request (see `LimitKind`). Default: no limit. */
  limit?: Limit
  /** Largest POST body in bytes. Default 64 KiB: the biggest tool input (two IR programs and feedback) is under 12 KiB. */
  maxBody?: number
  /** Override `DEADLINE_MS` (tests). */
  deadline?: Partial<typeof DEADLINE_MS>
  /** Where refusal and timeout lines go. Default: one JSON line on stderr. */
  log?: (line: LogLine) => void
  /** Adds to each fresh server after it is made (tests register a slow tool). */
  extend?: (server: McpServer) => void
}

export const GUIDE = 'https://matrix.reactopia.me/blog/mcp-server/'

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': '*, authorization',
  'access-control-expose-headers': '*',
  'access-control-max-age': '86400',
}

const REFUSED: Record<Exclude<Verdict, 'ok'>, { message: string; retry: number }> = {
  burst: { message: 'Too many requests from your network. Try again in a minute.', retry: 60 },
  minute: { message: 'Too many tool calls from your network. Try again in a minute.', retry: 60 },
  day: { message: 'The hosted Matrix MCP server has used its tool calls for today. Try again tomorrow, or run it locally (see the guide).', retry: 3600 },
}

const withCors = (res: Response): Response => {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } })

const errorOf = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })
const rpcError = (status: number, id: unknown, code: number, message: string, extra: Record<string, string> = {}) =>
  json(status, errorOf(id, code, message), extra)

const ABOUT = `Matrix MCP server (Dot/480).

This address speaks the Model Context Protocol over Streamable HTTP. Add it to an AI app as a remote MCP server:

  https://matrix.reactopia.me/mcp

Setup for Claude, ChatGPT, Cursor, VS Code and others: ${GUIDE}
`
/** The browser page is the same for everyone, so the CDN keeps it a day. Accept is part of the CDN's cache key, and
 *  `Vary` says so to any other cache: an MCP client's GET never gets this page. */
const ABOUT_HEADERS = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600, s-maxage=86400', vary: 'accept' }

/** Reads the body up to `max` bytes; null when it's bigger. */
async function readBody(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > max) return null
  const text = await req.text()
  return new TextEncoder().encode(text).length > max ? null : text
}

type Msg = { id?: unknown; method?: unknown } | null
/** The SDK's request-timeout code. */
const TIMEOUT = -32001

export function createHttpHandler(opts: HttpOptions): { fetch: (req: Request) => Promise<Response> } {
  const maxBody = opts.maxBody ?? 64 * 1024
  const deadline = { ...DEADLINE_MS, ...opts.deadline }
  const log = opts.log ?? (({ event, ...rest }: LogLine) => console.warn(JSON.stringify({ mcp: event, ...rest })))
  const factory = () => {
    const server = createServer({ remote: true, viewHtml: opts.viewHtml })
    opts.extend?.(server)
    return server
  }
  const mcp = createMcpHandler(factory, { legacy: 'stateless', maxRequestBodySize: maxBody })

  /** Runs one POST under `ms`. A late answer is aborted (which cancels the handler) and replaced by a JSON-RPC error.
   *  For an SSE answer the deadline covers the whole stream, so a stuck tool can't hold it open either. */
  async function bounded(req: Request, raw: string, body: unknown, msgs: Msg[], ms: number, timedOut: () => void): Promise<Response> {
    const ctrl = new AbortController()
    const fwd = new Request(req.url, { method: 'POST', headers: req.headers, body: raw, signal: AbortSignal.any([req.signal, ctrl.signal]) })
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>(ok => { timer = setTimeout(() => ok('late'), ms) })
    const message = `Request timed out after ${ms / 1000} s`
    const error = () => {
      const errs = msgs.filter(m => m?.id !== undefined && typeof m.method === 'string').map(m => errorOf(m!.id, TIMEOUT, message))
      return Array.isArray(body) ? errs : errs[0] ?? errorOf(null, TIMEOUT, message)
    }
    const res = await Promise.race([mcp.fetch(fwd, { parsedBody: body }), late])
    if (res === 'late') { ctrl.abort(); timedOut(); return json(200, error()) }
    if (!res.body || !(res.headers.get('content-type') ?? '').includes('text/event-stream')) { clearTimeout(timer); return res }
    const reader = res.body.getReader(), enc = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      async pull(c) {
        const r = await Promise.race([reader.read(), late])
        if (r === 'late') {
          ctrl.abort(); reader.cancel().catch(() => {}); timedOut()
          c.enqueue(enc.encode(`event: message\ndata: ${JSON.stringify(error())}\n\n`)); c.close(); return
        }
        if (r.done) { clearTimeout(timer); c.close(); return }
        c.enqueue(r.value)
      },
      cancel() { clearTimeout(timer); ctrl.abort(); return reader.cancel() },
    })
    return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers })
  }

  async function serve(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204 })
    const t0 = Date.now()
    let method = req.method
    const note = (event: LogLine['event'], status: number, reason: string) => log({ event, reason, method, status, ms: Date.now() - t0 })
    const refuse = (status: number, reason: string, res: Response) => { note('refused', status, reason); return res }
    const limited = async (kind: LimitKind, id: unknown) => {
      const verdict = opts.limit ? await opts.limit(req, kind) : 'ok'
      if (verdict === 'ok') return null
      const r = REFUSED[verdict]
      return refuse(429, verdict, rpcError(429, id, -32000, r.message, { 'retry-after': String(r.retry) }))
    }

    const busy = await limited('any', null)
    if (busy) return busy
    const accept = req.headers.get('accept') ?? ''
    if (req.method === 'GET' && accept.includes('text/html') && !accept.includes('text/event-stream')) {
      return new Response(ABOUT, { status: 200, headers: ABOUT_HEADERS })
    }
    if (req.method !== 'POST') return mcp.fetch(req)

    const raw = await readBody(req, maxBody)
    if (raw === null) return refuse(413, 'body', rpcError(413, null, -32600, `Request body over ${maxBody} bytes`))
    let body: unknown
    try { body = JSON.parse(raw) } catch { return refuse(400, 'parse', rpcError(400, null, -32700, 'Parse error')) }
    const msgs = (Array.isArray(body) ? body : [body]) as Msg[]
    const first = msgs[0]?.method
    method = Array.isArray(body) ? 'batch' : typeof first === 'string' ? first.slice(0, 48) : 'other'
    if (msgs.length > MAX_BATCH) return refuse(400, 'batch', rpcError(400, null, -32600, `Batch over ${MAX_BATCH} messages`))
    const call = msgs.find(m => m?.method === 'tools/call')
    if (call) {
      const tool = await limited('tool', call.id)
      if (tool) return tool
    }
    return bounded(req, raw, body, msgs, call ? deadline.tool : deadline.other, () => note('timeout', 200, 'deadline'))
  }

  return { fetch: async (req: Request) => withCors(await serve(req)) }
}
