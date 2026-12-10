# Matrix in your AI app

<!-- VISUAL: kind=card · what=hb-agent · notice=switch the state; an AI app sets this same card through the set_agent_state tool -->

Matrix runs an MCP server at this address:

```
https://matrix.reactopia.me/mcp
```

MCP (the Model Context Protocol) lets an AI app call tools on another server. Add this address to Claude, ChatGPT, Cursor, VS Code or any other app that takes a remote MCP server, and the model can draw any card on this site to a picture, write new cards in Field IR, score them against the design rules, fix what fails, and read a board as text. There is no sign-in and nothing to install.

## Add it to your app

Every app below needs the same two things: a name (use `dot-matrix`) and the address above. Pick yours.

### Claude (web, desktop and phone)

1. Open Customize, then Connectors.
2. Choose Add, then Add custom connector.
3. Paste the address, choose Continue, then Add. Pick No sign-in if it asks how to sign in.
4. In a chat, open the + menu, choose Connectors and turn Matrix on.

The free plan allows one custom connector. Once it's added, it works in the web, desktop and phone apps. On a Team or Enterprise plan, an owner adds it under Organization settings first.

### Claude Code

```sh
claude mcp add --transport http --scope user dot-matrix https://matrix.reactopia.me/mcp
```

`--scope user` makes it work in every project. Leave it out to add it to the current project only. `claude mcp list` should show it as connected, and `/mcp` in a session shows its tools.

### ChatGPT

1. Open Plugins (chatgpt.com/plugins) and choose +, then Add custom MCP server.
2. Name it `Matrix` and paste the address under Connection. Set authentication to none.
3. Tick the box that you understand, then choose Create as a plugin.
4. Open the new plugin from your plugins and install it.
5. In a chat, type @ and pick Matrix for the message that needs it.

OpenAI's help page lists this for Business, Enterprise and Edu workspaces, on the web only. On Business, only admins and owners can add one.

### Cursor and Grok Build

Add this to `~/.cursor/mcp.json` for every project, or to `.cursor/mcp.json` in one project:

```json
{
  "mcpServers": {
    "dot-matrix": { "url": "https://matrix.reactopia.me/mcp" }
  }
}
```

### VS Code

Open the Command Palette, run Chat: Open Customizations, then choose MCP Servers and Add Server. Pick HTTP, paste the address, name it `dot-matrix` and save it globally.

To share it with a project instead, add `.mcp.json` at the project's root:

```json
{
  "mcpServers": {
    "dot-matrix": { "type": "http", "url": "https://matrix.reactopia.me/mcp", "tools": ["*"] }
  }
}
```

### Windsurf and Devin Local

```sh
devin mcp add dot-matrix --url https://matrix.reactopia.me/mcp -s user
```

Or add it to `~/.config/devin/mcp_config.json` (`%APPDATA%\devin\mcp_config.json` on Windows):

```json
{
  "mcpServers": {
    "dot-matrix": { "url": "https://matrix.reactopia.me/mcp", "transport": "http" }
  }
}
```

### Codex

Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.dot-matrix]
url = "https://matrix.reactopia.me/mcp"
```

### Gemini CLI

```sh
gemini mcp add --transport http --scope user dot-matrix https://matrix.reactopia.me/mcp
```

The default scope is the current project, so `--scope user` makes it work everywhere.

### Any other app

If the app has a field for a remote MCP server or a server URL, paste the address there. If it can only start servers on your computer, give it this command, which forwards to the address:

```json
{
  "mcpServers": {
    "dot-matrix": { "command": "npx", "args": ["-y", "mcp-remote", "https://matrix.reactopia.me/mcp"] }
  }
}
```

That needs Node.js 20 or newer on your computer.

These steps follow each app's own docs as of December 2026. Apps move their menus often. If a name above has changed, look for MCP, Connectors or Tools in the app's settings.

## Check that it works

<!-- VISUAL: kind=card · what=level-03 · notice=the card the first prompt asks for; the model gets the same card back as a PNG -->

Ask the model:

```
Use the Matrix tools to show me the level-03 card.
```

It should call `render_card` and show a picture of the card above: a corridor of grey dots, a red invader at the far end, and a big 84. If it answers from memory instead, the tools aren't on for this chat.

## What to ask for

You don't need to name the tools. Ask for the result, and the model picks them:

- "Show me the afterlight card." The model renders it.
- "What does the heartbeat board show?" The model reads the board as text.
- "Make a dot card of rain on a window. Render it, score it, and fix whatever fails." The model writes a Field IR program, renders it, runs the score, and refines it until the gates pass.
- "Keep your status on the Matrix heartbeat card while you work." The model calls `set_agent_state` as it goes. Apps that support MCP Apps draw the living card right in the chat. The others show the state as text.

## The five tools

| Tool | Input | What comes back |
|---|---|---|
| `render_card` | a card `id`, or a card you write in Field IR, plus a time `t` and a size `px` from 1 to 2 | a PNG of the card and a line saying what it shows |
| `score_card` | the same card input | which design gates pass: dot size, the one red accent, the lattice sizes, density, motion |
| `refine_card` | a Field IR card and up to 4 rounds | each round's fixes and score, and the improved card |
| `describe_board` | a board or card id | the board's cards, their state and the words they show |
| `set_agent_state` | thinking, tool-running, awaiting-approval, error or done, plus a short label | the Heartbeat card in that state |

Card ids are the names in each card's link, such as `level-03` in `/widget/level-03/`. Board ids are the first part of a board's address, such as `heartbeat` in `/heartbeat/`.

## Cards the model writes

<!-- VISUAL: kind=interactive · what=program · notice=a program of the kind the model sends to render_card; change 12 to pack more bands onto the card -->

```
.5 + .5 * sin(u * 12 + v * 4 - t * 2)
```

A Field IR program gives each dot a brightness from 0 to 1. `u` and `v` are the dot's place across and down the card, from 0 to 1, and `t` is the time in seconds. The model sends a program like the one above as `ir`, and can add a second program as `accent` for the one red element. The [Field IR cookbook](field-ir-cookbook.md) has nine more to start from, and [A tiny language for dots](a-tiny-language-for-dots.md) explains how the language works.

The score is a set of checks, and passing them doesn't make a card good. Look at the render yourself and tell the model what to change: "more contrast", "less red", "bigger dots", "too busy" and "it flickers" all map onto `refine_card`'s fixes.

## Limits

- Each network can make 20 tool calls a minute. Over that, the call fails with "Too many tool calls from your network" for the rest of the minute.
- The server takes 800 tool calls a day in total. After that, every call fails with a message saying so until the next day (UTC).
- Renders go up to 2× size, and `refine_card` runs at most 4 rounds per call.
- Connecting and listing the tools don't count.

The server keeps nothing you send it. It counts calls per network under a keyed hash, never the IP address. The [privacy page](/privacy/#mcp) has the details.

## Run it on your own computer

The server is in the repository's `mcp/` folder. A local copy has no limits, renders up to 4×, refines up to 12 rounds, and adds two tools: `record_verdict`, which keeps your likes and kills of cards to rank new ones, and `push_to_device`, which sends a frame to a local address on your computer (such as `http://127.0.0.1:8080/frame`) or writes it to a folder. It refuses any other address, so a display elsewhere on your network needs a small relay on your computer.

```sh
git clone https://github.com/YashM20/dot-matrix
cd dot-matrix/mcp
pnpm install
pnpm build
```

Then point your app at it as a local server. For Claude Code:

```sh
claude mcp add dot-matrix -- /path/to/dot-matrix/mcp/node_modules/.bin/tsx /path/to/dot-matrix/mcp/src/main.ts
```

On Windows, use `tsx.cmd`. Start it through `tsx` directly and never through `pnpm run`, because pnpm prints a line that breaks the connection.

## When something goes wrong

| What you see | What to do |
|---|---|
| The tools don't show up | Restart the app or open a new chat, and check the connector is on for that chat |
| The model describes a card without calling a tool | Ask again and name Matrix, or turn the tools on for the chat |
| "Too many tool calls from your network" | Wait a minute |
| "used its tool calls for today" | Try again tomorrow, or run the server on your own computer |
| The app only starts local commands | Use the `mcp-remote` setup under Any other app |
| `set_agent_state` returns text and no card | The app doesn't draw MCP Apps yet. The state is still right |
