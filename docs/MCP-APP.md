# MCP App: Agent Heartbeat (`ui://dot-card/heartbeat`)

The P4 "Agent Heartbeat" card shipped as an MCP App: an agent calls `set_agent_state` and the host renders the living card inline. The code is in `mcp/` (its own `package.json`; nothing added to the root). Engine side: `src/engine/describe.ts`.

## Hosted endpoint (`https://matrix.reactopia.me/mcp`)

The same server runs on the site, so any MCP client can add it by URL. Setup per app is the guide [Matrix in your AI app](blog/mcp-server.md) (`/blog/mcp-server/`), with a short table in the README. It is listed in the MCP Registry as `io.github.YashM20/dot-matrix` from [`server.json`](../server.json).

- **Transport:** Streamable HTTP, stateless. `mcp/src/http.ts` wraps the SDK's `createMcpHandler`, which serves 2026-07-28 clients and, through its stateless fallback, 2025-era ones. Each request gets a fresh `createServer({ remote: true })`, so `describe_board({ id: 'hb-live' })` always reads the default state there.
- **Tools:** `set_agent_state`, `describe_board`, `render_card` (px ≤ 2), `score_card` (no like/kill history), `refine_card` (rounds ≤ 4). `record_verdict` and `push_to_device` are local only. The heartbeat card resource is served inline as on stdio.
- **Around the SDK:** open CORS (no cookies, no auth), a 64 KiB body cap, a plain-text page for a browser GET, and a `limit` hook on every POST that carries a `tools/call`.
- **Limits** (`api/_lib/mcp-limit.ts`): 20 tool calls a minute per network (IPv4 /24 or IPv6 /64, HMAC-hashed with `LIKE_HASH_KEY`) and 800 a UTC day in total, both counted in one commit on the likes' Upstash store. The commit also checks and charges the likes' daily command budget, so MCP traffic can't spend the quota likes need. With no store or a failing one, a per-instance counter keeps the per-network minute limit. A refused call is HTTP 429 with a JSON-RPC error and `Retry-After`.
- **Build:** Vercel compiles function files with tsc and doesn't bundle, so `pnpm mcp:bundle` (in the Vercel build command, before `pnpm build`) installs `mcp/` and runs `mcp/scripts/bundle-http.ts`. That bundles the server, engine, widgets, author scripts, SDK and zod, with the card HTML inlined, into `api/_lib/gen/mcp.mjs` (about 1.8 MB, gitignored). `api/mcp.ts` imports it; `api/_lib/gen/mcp.d.mts` is its hand-written type. `vercel.json` rewrites `/mcp` to `/api/mcp` with `maxDuration` 30 s.
- **Checks:** `mcp/test/http.ts` (in `pnpm test`) builds the real bundle and drives it with `Request`s: CORS, the browser page, initialize, the five tools and their caps, a PNG render, the card resource, refine, a refused call, bad JSON and an oversized body. `scripts/verify/mcp-limit.ts` (in `pnpm verify`) covers the limits on the in-memory store and the `vercel.json` wiring.

## Spec status (researched 2026-10-23)

| Topic | Current state | Source |
|---|---|---|
| Status | MCP Apps (SEP-1865) is an official, optional MCP **extension**. Spec `2026-01-26` is marked **Stable**; a `draft` folder is in progress. Extension id: `io.modelcontextprotocol/ui`, declared by clients under `capabilities.extensions` with `mimeTypes`. | [SEP-1865](https://modelcontextprotocol.io/seps/1865-mcp-apps-interactive-user-interfaces-for-mcp), [ext-apps repo](https://github.com/modelcontextprotocol/ext-apps), [spec 2026-01-26](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx) |
| Resource | URI scheme `ui://…`; MIME type `text/html;profile=mcp-app` (`RESOURCE_MIME_TYPE`). | spec |
| Tool → UI link | `_meta.ui.resourceUri` (+ optional `_meta.ui.visibility: ["model","app"]`). The flat `_meta["ui/resourceUri"]` is deprecated; `registerAppTool` still emits both. | spec, `@modelcontextprotocol/ext-apps/server` |
| Bridge | JSON-RPC 2.0 over `postMessage`. View → host: `ui/initialize` (`protocolVersion`, `appInfo`, `appCapabilities`) then `ui/notifications/initialized`, `ui/notifications/size-changed`, `ui/open-link`, `ui/message`, `ui/update-model-context`, `ui/request-display-mode`, and standard `tools/call` / `resources/read`. Host → view: `ui/notifications/tool-input` (once, before the result), `…/tool-input-partial`, `…/tool-result` (a `CallToolResult`), `…/tool-cancelled`, `…/host-context-changed`, request `ui/resource-teardown`. | spec |
| CSP | Hosts sandbox the view in an iframe. If `_meta.ui.csp` is omitted the default is `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:; connect-src 'none'`. Origins are allow-listed with `connectDomains`, `resourceDomains`, `frameDomains`, `baseUriDomains`; `permissions` covers camera/mic/geolocation/clipboard. | spec |
| SDK | The TypeScript SDK is now split into v2 packages. The task asked for `@modelcontextprotocol/sdk` (still 1.x on npm), but `@modelcontextprotocol/ext-apps` 2.x peers on **`@modelcontextprotocol/server` ^2** (plus `client`/`core`), so `mcp/` uses `server` 2.3.1 + `ext-apps` 2.0.3 + `zod` 4. | [npm](https://www.npmjs.com/package/@modelcontextprotocol/ext-apps), [basic-server-vanillajs example](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/basic-server-vanillajs) |
| Hosts | modelcontextprotocol.io lists Claude (web + Desktop), VS Code GitHub Copilot, Microsoft 365 Copilot, Goose, Postman, MCPJam and Archestra. The ext-apps README also lists ChatGPT. Third-party write-ups say Claude, VS Code Insiders and Goose shipped support on 2026-01-26 and ChatGPT followed that week, with gaps: VS Code has no fullscreen/PiP, ChatGPT has no tool calls from the UI, Claude needs domain signing. I could not confirm those gaps from official docs. | [MCP Apps overview](https://modelcontextprotocol.io/extensions/apps/overview), [alpic.ai](https://alpic.ai/blog/mcp-apps-goes-official-claude-chatgpt-support), [getdrio comparison](https://www.getdrio.com/blog/mcp-client-comparison) |

**Changes from the plan's assumptions:** none to the shape (`ui://` resource + inline render). The plan named `ui://dot-card`; the URI is now `ui://dot-card/heartbeat`, so more cards can live under `ui://dot-card/…`. The SDK changed as described in the SDK row above.

## What `mcp/` contains

- `src/server.ts`: `createServer()` registers three things.
  - `set_agent_state({ state, label? })`. `state` is a zod enum of the closed `HEARTBEAT_STATES` vocabulary. The tool links `ui://dot-card/heartbeat` and returns the `describe()` summary as text, plus `structuredContent { state, label, stateIndex, summary }`.
  - `describe_board({ id })`. `id` is a board id, a card id, or `hb-live` (the last state that was set). It returns the `describeBoard` / `describe` text plus structured JSON. A read-only tool.
  - The `ui://dot-card/heartbeat` resource, `text/html;profile=mcp-app`. Its `csp` lists no external origins.
- `src/main.ts`: stdio transport.
- `src/view/`: the card itself. `main.ts` builds `heartbeatCard(label)` from `src/widgets/boards/heartbeat.ts` and runs the usual pipeline: `sampleLayers` → `renderCanvas` on a canvas. `data.state` glides between states on a `DataSprings` (half-life 0.12 s), and red is used only while awaiting approval. The canvas `aria-label` and a polite live region carry the `describe()` summary, and `prefers-reduced-motion` cuts straight to the new state. `bridge.ts` is a hand-written view-side bridge. The official `App` class would pull in the client SDK and zod, and zod's JIT probes `new Function`.
- `scripts/build-view.ts` uses esbuild to build one self-contained `dist/heartbeat.html` (~53 KB). It adds a meta CSP with **hashes**: `default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; connect-src 'none'; …`, with no `unsafe-inline` and no `unsafe-eval`. The build fails if the bundle contains `eval(`, `new Function(`, `fetch(`, XHR, WebSocket or EventSource. The view never imports the Field IR, so the `new Function` backend cannot get in.
- `test/server.ts`: raw JSON-RPC over stdio. It runs initialize, then `tools/list` (checks `_meta.ui.resourceUri` and the enum), then `resources/read` (checks the MIME type and the hash CSP), then `tools/call` for all 5 states, a rejected bad state, and three `describe_board` cases.
- `test/host.ts` + `test/headless.ts`: a stand-in host built on the **official `AppBridge` + `PostMessageTransport`**. The card runs in a sandboxed `allow-scripts` iframe, driven by headless Chrome over CDP with Node's WebSocket. The host replays the recorded tool results, and each state is screenshotted to `.snapshots/mcp/heartbeat-<state>.png`.

```sh
cd mcp && pnpm i && pnpm start   # build the card, then serve MCP on stdio
pnpm test                        # build + stdio protocol test + headless Chrome host test
pnpm typecheck
```

Client config, for example Claude Desktop or VS Code `mcp.json`: `{ "command": "<repo>/mcp/node_modules/.bin/tsx", "args": ["<repo>/mcp/src/main.ts"] }`. On Windows use `tsx.cmd`. Run `pnpm build` once first. Do not launch it through `pnpm run`, because pnpm's script banner on stdout would corrupt the stdio JSON-RPC stream.

## Authoring tools (P6-E)

The P6 "AI authoring" loop (MASTER-PLAN §2.7, P6). The MCP surface is `mcp/src/author.ts`. The logic is in `scripts/author/` and uses Node built-ins only: `card.ts` (card input → preset), `score.ts` (gates), `refine.ts` (loop), `bt.ts` (Bradley–Terry), `verdicts.ts` (history) and `seeds.ts` (3 weak test programs; `npx tsx scripts/author/seeds.ts` prints their refinement). Fidelity scoring was moved out of the CLI into `scripts/lib/fidelity.ts` (`scoreFidelity`). `pnpm fidelity` prints the same table as before.

A card is `{ id }` (any preset) or an IR card: `{ ir, grid?, lattice?, tone?, accent?, accentCut?, gain?, level?, speed?, data?, name? }`. `ir` is Field IR source, drawn as one layer on `lattice` over the grid (default TILE 144×144 at 2.25 px). `accent` is an optional second program, lit in `active` red where its value is ≥ `accentCut`. `gain` and `level` reshape the tone, and `speed` scales `t`. TODO: switch this to card spec v1 (`src/spec`) once it lands.

| Tool | Input | Returns |
|---|---|---|
| `render_card` | card + `t?`, `px?` (1–4, default 2) | PNG as `image` content (base64), the `describe()` summary as text. Read-only. |
| `score_card` | card | Gates G1 dot integrity, G2 accent (≤ 1 active layer, red ≤ 12% of lit dots), G3 lattice ladder, G4 dot size (p90 lit-dot diameter ≥ 3 px at 1×), G5 perf, V2 tonal depth (opacity spread ≥ 0.3), V7 density (coverage 3–45%), L1 motion legibility (≤ 2 cells/frame, ≤ 50% dots changed/frame; animated cards only). Also returns metrics and the raw fidelity G1–G5 results. When a like/kill history exists it adds `preference`: the card's Bradley–Terry rank, plus liked/killed exemplars. Read-only. |
| `refine_card` | IR card + `feedback?`, `rounds?` (0–12, default 4) | The round history. Each round: render, score, then apply rule-based revisions for the failing gates: snap the lattice to the ladder, raise the lattice to the step that clears G4 (or for G5), turn the main layer grey and keep red only on its core, raise `accentCut`, stretch tone around the median, raise or lower `level`, slow `t`. The single revisions and their chained combination are all scored, and a round is kept only if the best one scores better. More gates passing wins, and ties go to the lower total deficit. The loop stops at the gate, after N rounds, or when nothing improves. |
| `record_verdict` | card + `verdict: like \| kill`, `note?` | Appends `{ ts, key, verdict, note, card? }` to `.dot480/verdicts.jsonl` (gitignored; override the path with `DOT480_VERDICTS`). Returns the card's new rank. |
| `push_to_device` | card + `target: http \| file`, `t?` | Returns `not configured` by default. `http` needs `DOT480_DEVICE_URL` set to a **loopback** http(s) URL; any other host is refused. It POSTs the frame `{ key, cols, rows, pitch, t, dots: [x, y, r, opacity, color][] }` with a 3 s timeout. `file` needs `DOT480_DEVICE_DIR` and writes `<key>.json` there. Nothing else is contacted. |
| `describe_board`, `set_agent_state` | (above) | (above) |

**No LLM inside.** `refine_card` is deterministic and local. The critic half of §2.7 is the MCP host model: "screenshot-worthy?", ranked defects, the kill veto, and comparison with Bradley–Terry exemplars. It looks at `render_card`, reads `score_card` (including `preference.exemplars`, which it can render for comparison), and steers the next `refine_card` call with `feedback`. Feedback keywords map onto the same rules: "contrast"/"flat", "red"/"accent", "bigger"/"legible", "finer", "busy"/"dense", "sparse"/"dim", "flicker"/"too fast". A revision asked for in feedback is also kept when the score stays equal. Heroes still need a human like (§2.4). The host should call `record_verdict` only when the user gives a verdict.

**Bradley–Terry** (`scripts/author/bt.ts`): every liked card beats every killed card. Each verdict also counts as a game against a fixed neutral anchor (strength 1): a like is a win, a kill is a loss. Every card also gets one virtual win and one virtual loss against the anchor as a prior. Strengths are fitted with Hunter's MM iteration. Keys are sorted, so the same records in any order give the same fit. Preset cards are keyed by id and IR cards by `ir:<fnv1a of the normalised card>`.

### Adding it to a client (documentation only; nothing is registered by this repo)

Claude Code (project `.mcp.json`, or `claude mcp add`):

```json
{ "mcpServers": { "dot-matrix": { "command": "<repo>/mcp/node_modules/.bin/tsx", "args": ["<repo>/mcp/src/main.ts"] } } }
```

```sh
claude mcp add dot-matrix -- <repo>/mcp/node_modules/.bin/tsx <repo>/mcp/src/main.ts
```

Claude Desktop (`claude_desktop_config.json`: `%APPDATA%\Claude\` on Windows, `~/Library/Application Support/Claude/` on macOS) uses the same `mcpServers` block. On Windows use `tsx.cmd` and backslash-escaped paths. Add `"env": { "DOT480_DEVICE_URL": "http://127.0.0.1:8480/frame" }` only if a local device is listening there.

`pnpm test` in `mcp/` also runs `test/author.ts`. That test goes over stdio JSON-RPC and writes its verdicts to a temp file. It checks: render returns a valid PNG for a preset and for an IR card; bad IR gives a positioned error; score returns every gate; refine finishes within N rounds and never gets worse on the 3 seeds; BT gives ranks and exemplars; the BT fit is deterministic; push_to_device stays unconfigured or refuses a non-loopback URL.

## Not verified

- Rendering inside a real host: Claude, ChatGPT, VS Code Copilot or M365 Copilot. Nothing was registered or published.
- Host-specific requirements: Claude's domain signing, ChatGPT's Apps SDK review and `_meta` extras.
- Whether a host that injects its own inline script into the view would conflict with the hash-only meta CSP. The spec does not require hosts to inject anything.
- Authoring tools: not tried in a real host, so whether hosts show the `image` content inline is not checked. `push_to_device` http has not been tested against a real device. The author gates are proxies, not calibrated against the user's taste (§2.5, P0-F). G5 is a wall-clock timing, so under machine load it can fail on its own; a refine run can then stop early or report a different round count.
- The hosted endpoint in clients other than Claude Code: claude.ai, ChatGPT, Cursor, VS Code, Windsurf, Codex and Gemini follow each app's own docs and were not tried. Whether claude.ai or ChatGPT draws the heartbeat card inline from the hosted server is not checked.
- T3 Code (2026-12-09, stdio): all tools work, but it showed only the text result of `set_agent_state` and did not draw the card.
