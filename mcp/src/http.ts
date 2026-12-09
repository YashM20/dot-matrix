/**
 * The hosted MCP endpoint (https://matrix.reactopia.me/mcp, served by `api/mcp.ts` from the bundle that
 * `scripts/bundle-http.ts` builds). Streamable HTTP, stateless: every request gets a fresh
 * `createServer({ remote: true })`. The SDK's `createMcpHandler` serves 2026-07-28 clients and, through its
 * stateless fallback, 2025-era ones.
 *
 * Around the SDK handler this adds three things:
 *  - open CORS (no cookies, no auth, so `*` is safe), for browser-based clients and inspectors;
 *  - a body cap and one JSON parse, so a POST carrying `tools/call` passes the `limit` hook before any tool runs;
 *  - a short plain-text answer for a person who opens the URL in a browser.
 */
import { createMcpHandler } from '@modelcontextprotocol/server'
import { createServer } from './server'

/** `ok`, or why a tool call was refused: too many from this network this minute, or the endpoint's day is spent. */
export type Verdict = 'ok' | 'minute' | 'day'
export type Limit = (req: Request) => Promise<Verdict>

export interface HttpOptions {
  viewHtml: () => string
  /** Called once per POST that carries a tools/call. Default: no limit. */
  limit?: Limit
  /** Largest POST body in bytes. Default 64 KiB: the biggest tool input (two IR programs and feedback) is under 12 KiB. */
  maxBody?: number
}

export const GUIDE = 'https://github.com/YashM20/dot-matrix#use-it-from-an-ai-app'

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': '*, authorization',
  'access-control-expose-headers': '*',
  'access-control-max-age': '86400',
}

const REFUSED: Record<Exclude<Verdict, 'ok'>, { message: string; retry: number }> = {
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

const rpcError = (status: number, id: unknown, code: number, message: string, extra: Record<string, string> = {}) =>
  json(status, { jsonrpc: '2.0', id: id ?? null, error: { code, message } }, extra)

const ABOUT = `Matrix MCP server (Dot/480).

This address speaks the Model Context Protocol over Streamable HTTP. Add it to an AI app as a remote MCP server:

  https://matrix.reactopia.me/mcp

Setup for Claude, ChatGPT, Cursor, VS Code and others: ${GUIDE}
`

/** Reads the body up to `max` bytes; null when it's bigger. */
async function readBody(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > max) return null
  const text = await req.text()
  return new TextEncoder().encode(text).length > max ? null : text
}

export function createHttpHandler(opts: HttpOptions): { fetch: (req: Request) => Promise<Response> } {
  const maxBody = opts.maxBody ?? 64 * 1024
  const mcp = createMcpHandler(() => createServer({ remote: true, viewHtml: opts.viewHtml }), { legacy: 'stateless', maxRequestBodySize: maxBody })

  async function serve(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204 })
    const accept = req.headers.get('accept') ?? ''
    if (req.method === 'GET' && accept.includes('text/html') && !accept.includes('text/event-stream')) {
      return new Response(ABOUT, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    }
    if (req.method !== 'POST') return mcp.fetch(req)

    const raw = await readBody(req, maxBody)
    if (raw === null) return rpcError(413, null, -32600, `Request body over ${maxBody} bytes`)
    let body: unknown
    try { body = JSON.parse(raw) } catch { return rpcError(400, null, -32700, 'Parse error') }
    const call = (Array.isArray(body) ? body : [body]).find(m => (m as { method?: unknown } | null)?.method === 'tools/call') as { id?: unknown } | undefined
    if (call && opts.limit) {
      const verdict = await opts.limit(req)
      if (verdict !== 'ok') {
        const r = REFUSED[verdict]
        return rpcError(429, call.id, -32000, r.message, { 'retry-after': String(r.retry) })
      }
    }
    return mcp.fetch(req, { parsedBody: body })
  }

  return { fetch: async (req: Request) => withCors(await serve(req)) }
}
