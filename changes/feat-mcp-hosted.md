visitor: Add https://matrix.reactopia.me/mcp to Claude, ChatGPT, Cursor or VS Code, and the AI can render, score and refine dot cards.
engineering: The MCP server is hosted at /mcp (Streamable HTTP, stateless, `mcp/src/http.ts` bundled into `api/mcp.ts` at deploy) with per-network and daily limits on the likes' Upstash store, listed in the MCP Registry via `server.json` (PR #624).
