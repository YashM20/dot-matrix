// The exports of `mcp.mjs`, which `pnpm mcp:bundle` builds at deploy time from mcp/src/http-entry.ts (it is
// gitignored). Hand-written: keep it in step with mcp/src/http-entry.ts and mcp/src/http.ts.
export type Verdict = 'ok' | 'minute' | 'day'
export declare function mcpHandler(o?: { limit?: (req: Request) => Promise<Verdict> }): { fetch: (req: Request) => Promise<Response> }
