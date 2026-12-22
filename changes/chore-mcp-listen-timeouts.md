visitor: none
engineering: The hosted MCP server advertises no list changes, so a 2026-07-28 client's `subscriptions/listen` gets its ack and closes at once instead of holding the Vercel function to its 30 s limit; `mcp/test/http.ts` pins that, and the quick 405 for GET and DELETE (#894).
