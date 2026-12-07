# AGENTS.md

## What this is
Dot/480 — a field-based dot-matrix UI engine. Full spec lives in two docs, always read them first, don't duplicate their content here:
- `docs/DOT-MATRIX-ENGINE-PLAN.md` — architecture, modules, algorithms
- `DESIGN.md` — tokens, colors, typography, components

This file only holds things that would break the project if an agent guessed wrong, and that don't change as models get smarter.

## Non-negotiables
- Every visual = `Field → Grid Sampler → Renderer`. Never hand-draw a widget outside this pipeline. Widgets are `Layer[]` (field + tone) placed in cell space via `src/engine/layout.ts`; text goes through `textAt`/`T.big` so glyph pixels stay dot-aligned. Bigger elements use a coarser `lattice` or dot `sites`, never clusters of small dots. Check new cards against their reference with `pnpm snap`.
- One accent color per board (`{colors.dotActive}`). If you're about to add a second, stop and ask.
- Quantize UI dot sizes (`{grid.quantizeSteps}`); only photos skip quantization.
- `src/engine/` stays framework-free — no React, no UI library, no new npm dependency, ever. It's plain TypeScript + browser Canvas/SVG/WebGL2 APIs only. New deps (if truly needed) only go in the app-level `package.json` for playground UI code (`src/components/playground/`), never for anything under `src/engine/`.
- Dot roundness = squircle exponent (`cornerRoundness` → `n = 2 + 30r²`), not a radius enum. Don't reintroduce shape presets.
- A card with state of its own changes it only on live frames. When `pureDraw(ctx)` is true (`describe()`, exports, X-ray, goldens), it draws that state as it stands and changes nothing; `scripts/verify/card-state.ts` checks every card (#565).
- Renderer choice (`svg` / `canvas` / `webgl`) is decided by dot count, animation and GPU-tagged layers, not by convenience — check the rules in `DESIGN.md` before hardcoding one.

## The site
- Card pixels are pinned by `goldens/<board>.json` (one file per board): UI/chrome work must keep `pnpm golden --check` matching. Regenerate goldens only for an intended card change.
- First-load JS stays ≤ 150 kB gz (`scripts/site/size.ts --check`, run in CI). New views and features load lazily.
- First-load code never value-imports the `src/engine` barrel (one value import pulls every engine module into first load): import engine modules by path; type imports are fine. `size.ts --check` fails if the IR parser returns to first load.
- Release flags (`src/site/flags.ts`) come from the registry default, the build value `VITE_FLAG_<ID>` and `localStorage['dot480:flags']` only. Never read a flag from the URL. Browser probes seed flags with `launch(w, h, { flags })`.
- Board ids are URLs (`/<board>/`). Rename what visitors see with `boardLabel`; keep old ids working with `boardAliases` (`src/widgets/manifest.ts`).
- Which doc is current: `docs/README.md`. What's done and next: `docs/PROGRESS.md`. How work moves: `docs/CHECKPOINTS.md`.
- File size, for hand-written code and CSS: aim for ≤ 300 lines, review anything over 500, and never exceed 800. Split by concern, not by line count. Generated data (goldens, `ids.json`, lockfiles) is exempt. Enforced by `scripts/site/file-size.ts` in `pnpm check`; its allowlist holds the current overages (issue #76).

## Testing: run what the change touches
- While iterating, test the module, not the world: `pnpm typecheck`, `pnpm exec oxlint <changed files>`, the area's own script (`pnpm exec tsx scripts/<area>.ts`, see its header), `pnpm golden --check` only if card pixels could move, `scripts/site/size.ts --check` (after `vite build`) only if first-load imports changed, and only the browser probe for the area you touched.
- Run the full suite (`pnpm check`, `pnpm golden --check`, size, the browser probes) only before a push or merge of bulk/cross-cutting work, or after a core change (sampler, renderers, layout, fields, `widgets/types`, manifest). It is slow; don't rerun it per edit.
- What to add: one check per bug you fix, so it can't come back. No tests-per-line target. Use a Node check (`scripts/verify/`, the area's script) whenever the browser isn't needed; add a browser probe only for real input, layout or rendering behaviour, and map it in `scripts/ci/affected.ts`.
- CI does the heavy work: PR pushes run only the affected probes (label a PR `full-probes` for all), and `gh workflow run goldens -f branch=<branch>` regenerates goldens on a runner (`docs/HARNESS.md`).

## Before changing a generator or token
1. Check if it's already covered by an existing `Field` function — new generators should be rare.
2. Update `DESIGN.md` token tables in the same PR if you add/rename a token. Stale tokens are worse than missing docs.
3. Don't invent new token names that shadow existing ones (`{colors.dotActive}` not `{colors.accent}` / `{colors.primary}` / etc).

## Keeping this file from going stale
- This file describes *invariants*, not current model capabilities, current library versions, or current best practices — those change and don't belong here.
- If you (the agent) notice an instruction here contradicts what's actually in the code or in `DESIGN.md`/`PLAN.md`, the code and those two docs win — fix this file to match them, don't fix the code to match this file.
- Re-verify this file's claims against the actual repo state at the start of any nontrivial task; don't assume it's been kept in sync.
- Keep this file under ~60 lines. If it's growing, the content probably belongs in `DESIGN.md`/`PLAN.md` instead — link to it, don't inline it.