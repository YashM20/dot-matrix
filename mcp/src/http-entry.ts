/**
 * Entry of the hosted bundle (`scripts/bundle-http.ts` → `api/_lib/gen/mcp.mjs`). The card HTML is inlined
 * here (esbuild's text loader), so the Vercel function needs no file next to it. `api/_lib/gen/mcp.d.mts`
 * declares this module's exports for the function; keep the two in step.
 */
import html from '../dist/heartbeat.html'
import { createHttpHandler, type HttpOptions } from './http'

export { DEADLINE_MS, MAX_BATCH } from './http'

export function mcpHandler(o: Omit<HttpOptions, 'viewHtml'> = {}) {
  return createHttpHandler({ ...o, viewHtml: () => html })
}
