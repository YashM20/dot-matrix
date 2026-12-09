/**
 * Entry of the hosted bundle (`scripts/bundle-http.ts` → `api/_lib/gen/mcp.mjs`). The card HTML is inlined
 * here (esbuild's text loader), so the Vercel function needs no file next to it. `api/_lib/gen/mcp.d.mts`
 * declares this module's exports for the function; keep the two in step.
 */
import html from '../dist/heartbeat.html'
import { createHttpHandler, type Limit } from './http'

export function mcpHandler(o: { limit?: Limit } = {}) {
  return createHttpHandler({ ...o, viewHtml: () => html })
}
