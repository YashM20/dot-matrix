// The exports of `mcp.mjs`, which `pnpm mcp:bundle` builds at deploy time from mcp/src/http-entry.ts (it is
// gitignored). Hand-written: keep it in step with mcp/src/http-entry.ts and mcp/src/http.ts.
export type Verdict = 'ok' | 'burst' | 'minute' | 'day'
export type LimitKind = 'any' | 'tool'
export declare const DEADLINE_MS: { tool: number; other: number }
export declare const MAX_BATCH: number
export declare function mcpHandler(o?: { limit?: (req: Request, kind: LimitKind) => Promise<Verdict> }): { fetch: (req: Request) => Promise<Response> }
