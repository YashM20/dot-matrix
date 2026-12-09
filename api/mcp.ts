/**
 * `/mcp` (rewritten here in vercel.json): the hosted Matrix MCP server, Streamable HTTP, stateless.
 * The server is `mcp/src/http.ts`, bundled at deploy time into `./_lib/gen/mcp.mjs` (`pnpm mcp:bundle`);
 * the rate limits are `./_lib/mcp-limit.ts`.
 */
import { mcpHandler } from './_lib/gen/mcp.mjs'
import { mcpLimit } from './_lib/mcp-limit.js'

export default mcpHandler({ limit: mcpLimit() })
