# Visual-Equivalence Harness — Minimal

## Today's harness (updated 2026-11-06)
- **Quick tier, while building:** `pnpm typecheck`, `pnpm exec oxlint <changed files>`, the area's own script (`scripts/<area>.ts`), and `pnpm golden --check` when card pixels could move. Wall-clock checks only warn unless `DOT_TIMING=strict` (`scripts/lib/check.ts`); the live-card frame budget is gated in CI by its own job (below). The tiers are in `docs/CHECKPOINTS.md`.
- **Typecheck (#544):** `pnpm typecheck` runs `tsrs -b --fast`, the oxc team's Rust port of the TypeScript 7 compiler, on the root tsconfigs (about 0.6 s on a CI runner, against 15 s for TypeScript 6). Then `scripts/site/typecheck-guard.ts` runs tsrs on a fixture with one planted error and fails if that error stops showing up, so a broken or silent tsrs can't pass. tsrs is a pinned beta. `typescript` 7.0.2 stays for editors and as the reference: if tsrs and `pnpm exec tsc -b` ever disagree, trust tsc and file it. The prose lint and the registry generator use the classic TypeScript API, which TypeScript 7 doesn't ship, so they import TypeScript 6 under the `typescript6` alias. `pnpm build`, which Vercel runs for production, typechecks the app, `vite.config.ts` and `api/` with TypeScript 7 (`tsc -b tsconfig.app.json tsconfig.node.json api`, about 2 s) so a deploy never depends on the beta. It leaves out `tsconfig.scripts.json`: `scripts/` is checked by `pnpm typecheck` in CI only, so a script's type error can't block a deploy while CI is green (#553).
- **`pnpm check`** is `pnpm check:static` (`pnpm typecheck`: tsrs and its guard, oxlint, file size, credits, favicon, headers, URLs, prose lint, analytics) and then `pnpm verify`.
- **CI** (`.github/workflows/ci.yml`, #199) runs once per push as six parallel jobs: typecheck + lint, verify (in three parts on three runners), card state (#565, `scripts/verify/card-state.ts`, on its own runner and not in `pnpm verify`), frame budget (#522), build + site checks (`vite build`, size, theme, headers, SEO, `golden --check`) and mcp. The `check + build` job passes only when all six pass, and the `main` ruleset requires it by that name. It starts with them and reads their results from the API, so it doesn't queue for a runner after they finish and it goes red on the first failed job. The perf report runs beside the gate as a report, and React Doctor (#210) as a report step in the mcp job. Inside each job the independent checks share the runner's 4 cores (#544): `scripts/ci/parallel.ts` runs a step's parts at once, and `pnpm verify` runs its groups (`scripts/verify/groups.ts`) on 4 workers, then the groups with timing checks (`timing: true`) one at a time with nothing else running (`--jobs 1` for one process, `--only <group,...>` for some, `--shard k/n` for one part of n). Details: `docs/DEPLOY.md` › CI. On a PR, verify runs `--base HEAD^1` and skips the groups no changed file can reach (`scripts/verify/select.ts`, #561); a PR run that skipped any group uploads no `ci-pass-<tree>`, so a merge push to `main` with that tree runs CI in full (#562), like the probes below.
- **Pass markers** (#559): each gated CI job hashes its inputs (`scripts/ci/job-key.ts`: every tracked file but prose, plus Node, the platform and the build env) and saves `pass-<job>-<hash>` when every step passed. A PR job that finds its key skips its steps and still passes the gate; its summary names the marker. Main, the nightly run, dispatches and PRs labelled `no-skip` always run in full. `scripts/ci/job-key-check.ts` in the static job proves every input moves the key and no job reads the prose it leaves out. Details: `docs/DEPLOY.md` › CI.
- **Built `dist/` cache** (#560): CI's build job and the probes build each restore `dist/` under a key from `scripts/ci/dist-key.ts` and skip the build on a hit; the site checks still run. The key hashes every tracked file except its `DENY` list (docs other than `docs/blog/`, `changes/`, other workflows, the verify harness, browser probes, `mcp/`, `api/` and a few more), plus the build env (`SITE_URL`, every `VITE_*`), Node and the platform. `scripts/ci/dist-key-check.ts` in the static job walks the build's imports and file reads and fails if one reaches a denied path; to add a path to `DENY`, give the reason there. The nightly run builds fresh and fails if its `dist/` differs from the cached one under the same key.
- **Actions cache budget (#604):** the repo has 10 GB of Actions cache, and GitHub evicts the least recently used entries past that, main's included. A PR run's cache can be read only by that PR, so the two big caches save on `main` only (push, nightly, dispatch) and PRs just restore them: the pnpm store (the setup action keys it as setup-node did, `node-cache-<OS>-<arch>-pnpm-<lockfile hash>`) and the widget OG images (`og-`, saved only when the build rendered or dropped an image). The small ones still save on PRs because the same PR reads them again: `dist-` (a later push that changes only `DENY` paths, a re-run), `nm-` (the probe shards of a PR that changes the lockfile) and the version-keyed tool caches (`lh-`, `pw-`, `seo-tools-`), which a PR saves only when it bumps the version. `vercel-` saves on PRs because the preview workflow runs only on PRs. `.github/workflows/cache-prune.yml` runs daily (`40 4 * * *` UTC) and deletes the caches of closed PRs and deleted branches, never main's; a dispatch is a dry run unless `dry_run` is unchecked.
- **Browser probes** run in the `probes` workflow (below) or locally, one at a time: `scripts/*-browser.ts` and `scripts/site/*-browser.ts`. The site's own are `browse-browser.ts` (the `/browse/` page, #205), `chunks-browser.ts` (a missing board chunk after a deploy, #211), `csp-browser.ts` (CSP and Trusted Types on every page), `analytics-browser.ts`, `layout.ts`, `mobile.ts`, `theme-boot.ts`, `theme-picker.ts` and `a11y.ts` (`pnpm a11y`, axe-core). `launch(w, h, { flags })` in `scripts/lib/cdp.ts` seeds release flags through `localStorage`; the URL never sets them.
- **Pixels:** `pnpm golden --check` against `goldens/<board>.json`, `pnpm snap` for PNGs, `pnpm fidelity` for the reference gates.

## Probes in CI
`.github/workflows/probes.yml` runs the browser probes and screenshots on GitHub's runners, so nobody queues for the laptop. One job builds `dist/`; the probe shards and the screenshot job reuse it. It is a report: it is not part of the `check + build` gate.
- **On a pull request** that touches `src/`, `scripts/`, `public/`, `index.html` or `vite.config.ts`, it runs the probes the PR's changes reach, plus the smoke set (`chunks`, `a11y`, `theme-boot`), and captures a default set of screenshots: home, `/browse/` and `/widget/timer/` at 1280 and 390, in both schemes. The build job log and the run summary list the picked probes and the file behind each.
- **Which probes:** `scripts/ci/affected.ts` maps path globs to probes for `git diff --name-only <base>...HEAD`. A probe's own script picks that probe. Shared code (`src/engine/`, `src/hooks/`, `src/widgets/types*` and `manifest*`, `DotCanvas`, `DotWidget`, `scripts/lib/`, `scripts/ci/`, `vite.config.ts`, `index.html`, `package.json`, the lockfile, this workflow) runs every probe, and so does any path with no row. Try a table change with `pnpm exec tsx scripts/ci/affected.ts --files <path,path>`.
- **Every probe** runs on a push to `main`, on the nightly schedule (`30 3 * * *` UTC, no result-cache skip), on a dispatch with `probes=all`, and on a PR with the `full-probes` label (adding the label starts the run). When a same-repo PR run executes every probe (`probes == all`, no board filter) and passes, `record-pass` uploads `probes-pass-<tree>` so a two-parent merge push to `main` with that exact tree and PR head skips redundant probes (and 4-shard Lighthouse) (#562); partial affected-only PR probe runs never upload it, so `main` still runs the full suite.
- **The table** of probes is `scripts/ci/probe-list.ts` (`scripts/ci/probes.ts --list` prints it). Long probes are split into slices under a shared `group` name (`mobile-boards`, `csp`, `nav`, `layout`, `editor`, `a11y`, `life`, `viewport-frames`, `card-tap`), so `affected.ts` and `--only` can ask for the group while CI runs its slices across shards. Add a new probe there, with its measured seconds, and give it a row in `affected.ts`. Both full and partial runs pack picked probes with `packShards`, keeping timing-sensitive (`exclusive`) probes one at a time on their own shard and running non-exclusive shards up to two probes at once on a 4-vCPU runner (`PROBE_CONCURRENCY`, ephemeral ports, grouped logs). Each shard prints its timing table in the job summary so `secs` stays current.
- **Deadlines and watchdog (#564):** `scripts/ci/probes.ts` sets `DOT_PROBE_DEADLINE_S` on each child probe (about 3× `secs` + 30 s, floored above each probe's own waits and capped 15 s under `timeoutMin`, with a hard runner backstop 15 s later). `scripts/lib/chrome.ts` and `scripts/lib/cdp.ts` arm that deadline only when `DOT_PROBE_DEADLINE_S` is set (never in standalone tools like `pnpm shots` or inside the `probes.ts` runner itself); on expiry it prints the active wait label, stops local servers, kills Chrome and exits 124. Override with `DOT_PROBE_DEADLINE_S=<secs>` or disable with `DOT_PROBE_DEADLINE_S=0`. As a backstop for stuck CI workflows, `.github/workflows/watchdog.yml` runs every 30 minutes with `GITHUB_TOKEN` (`actions: write`) and cancels any non-dispatch run active past 75 minutes since its first job started.
- **Lighthouse** (`scripts/ci/lighthouse.ts`, the `lighthouse` job): the one way Lighthouse runs here, also used by the SEO audit below. The PageSpeed Insights engine, with no API key, on the SEO routes (home, `/browse/`, three boards, two widget pages, the blog, two posts, `/about/`, `/privacy`, `/terms`), mobile and desktop. A build is served the way Vercel serves it (`scripts/site/serve.ts`: `vercel.json` redirects and headers, compression, real 404s), and the runner caches the `lighthouse` CLI binary so audits skip `pnpm dlx`. It writes the Performance, Accessibility, SEO and Best practices scores, LCP, CLS, TBT and every audit that lost points to the run summary and the `lighthouse-<id>` artifact. Full runs shard the 24 route-and-form audits across four runners (`--slice 1/4`..`4/4`) on the nightly scheduled run (`30 3 * * *` UTC), on any push to `main` that doesn't skip via `probes-pass-<tree>`, and on a dispatch that asks for it (`-f lighthouse=build`; a dispatch skips Lighthouse by default). On a PR push, the 3-route mobile check (`/`, `/henry/`, `/mosaic/`, 90 s limit per audit) runs when the PR changes site or SEO files (`affected.ts --lighthouse`) or carries the `lighthouse` label (adding the label runs Lighthouse on its own). A dispatch with `-f lighthouse=live` (or `both`) audits the production site instead. To measure a perf change, aim it: `-f lighthouse_routes=/,/mosaic/ -f lighthouse_runs=3` audits only those routes, three times each, reports the run with the median TBT (every run's TBT in brackets) and keeps the traces in the artifact for the Performance panel. `scripts/ci/lh-trace.ts <trace.json>` reads one of those traces without a browser: each long main-thread task, the ms Lighthouse counts for it, how long it waited on the GPU process, its GC count and the page code that left a stack in it (#643). The table names each route's LCP element. CI builds carry no PostHog token, so they don't show the consent banner a new visitor gets on the live site: add `-f consent=true` to build with a stand-in token (nobody presses Allow, so nothing is sent). The script stops before its step's limit and lists the finished rows and the pages it didn't reach (`--budget`, #786); on a build a page not reached fails the job, since its gates never ran. Every page of the live site at once is the Live sweep below. A report: runner timings are noisy, with one gate that isn't a timing: on a build, an audit whose LCP element is in the consent banner fails (#757). `scripts/site/perf-check.ts` in CI pins what it found, without a browser.
- **Screenshots** are `route@width[@theme][@option...]` items for `scripts/ci/shots.ts`: widths up to 600 are a phone; theme is `dark`, `light` or a full name like `light_cobalt`. Options come from a fixed list: `2x` (device scale 2), `xray` (the flag on), `make` and `lab` (that flag on; every other flag keeps the visitor's value, #524), `more` (the widget page's MORE open), `card-more` (the first card row's MORE open), `other-tab` (the editor's two-tab note), `display` (the DISPLAY ▾ menu), `theme` (the THEME popover), `bar-theme` (the site bar's THEME popover on the blog and legal pages), `tools` (the phone TOOLS sheet), `boards` (the BOARDS sheet at its last category, LAB), `wallpaper` (the first card row's MORE, then "Make wallpaper": the maker open, #133), `xray-dot` (the xray flag on, ⇧X, a lit dot on the first card hovered so its X-ray tooltip shows, #74), `help` (the `?` help sheet open, #35) and `pro` (Pro mode on before the page loads); `card-more`, `display`, `theme`, `bar-theme`, `tools`, `boards`, `wallpaper`, `xray-dot` and `help` capture the viewport only, e.g. `/widget/timer/@390@light@2x@more`. `hover=<key>` and `focus=<key>` hover or keyboard-focus a card control by its data key (focus by Shift+Tab, then Tab) and capture the viewport, e.g. `/widget/inst-cutoff/@1280@light@focus=cutoff`.
- **On demand**, for agents. `gh run watch` is not allowed: list the runs and check back.
  ```bash
  git push
  gh workflow run probes --ref <branch> -f probes=browse -f shots=/browse/@1280,/@390@light
  gh run list --workflow probes --branch <branch> --limit 3   # status, conclusion and the run id
  gh run download <id> -n screenshots -D <dir>                # PNGs, once the run is done
  gh run download <id> -n probe-captures-3 -D <dir>           # a shard's own .snapshots/, to see a failure
  gh run view <id> --log-failed                               # the failing probe's output
  ```
  `probes=all` runs every probe, `probes=none` (the default) only the screenshots; an empty `shots` skips the screenshot job. In Git Bash on Windows, prefix the command with `MSYS_NO_PATHCONV=1` (or drop the leading `/` of each route): Git Bash rewrites `/browse/` into a Windows path.

## Goldens in CI
Regenerate `goldens/<board>.json` on a runner instead of a laptop, after an intended card change:
```bash
gh workflow run goldens -f branch=<branch>
```
The `goldens` workflow runs `scripts/golden.ts` on that branch (restoring the cached `node_modules`) and commits the changed files back as `Regenerate goldens`, only when one changed. It refuses `main` and does nothing in a fork. Because the workflow pushes with `GITHUB_TOKEN`, it dispatches CI on the branch (and on an open PR, any `action_required` pull_request run still needs approval unless the workflow pushes with a repo PAT or GitHub App). Merge the new commit before you push again: `git pull` on the branch.

## Frame budgets in CI
### The gate (#522)
The `frame budget` job in `ci.yml` runs `scripts/frame-gate.ts` on every push and PR, and `check + build` gates on it (its `REQUIRED` list). It times every animated CPU card in Node (layers + sample into a `DotBuffer`, as the bench does below): the card mounts at t = 0, runs 6 s of frames at its own fps, then the median of 12 s of frames. It reads each median in reference ms, the card's time on the runner `scripts/lib/frame-baseline.json` was read on (the slower runner class, where main's perf report reads the same numbers).

The reference workload is the cards themselves. GitHub's runners differ by up to 2×, and a plain float loop doesn't track that: on three runners it read 1.21× and 1.42× apart while the cards read 1.48× and 1.91× apart. The cards track each other closely, and closest within a cost band, since a heavy card speeds up less on a fast runner than a 1 ms one. So the runner factor k is the median, over the cards with a baseline of at least 1.5 ms (about 33, the band where the budget bites), of each card's time here over its baseline, and each card reads raw ms ÷ k. One card that slows down can't move that median.

A change that moves every card moves k with them, so the gate also times the float loop (`spin` in `scripts/lib/load.ts`) beside the frames and holds k over the loop's speed (`drift`) between 0.75 and 1.5. On the runners of #522 drift read 0.93 on the fastest and 1.25 on the slowest. Past 1.5 the job fails with "every card got slower together". Under 0.75 it fails with "every card got faster together: regenerate the baseline", since a speed-up that skips the heavy cards would make them read slow. The limit, plainly: a slowdown of every card by the same share passes this check up to about 20 % on the slower runner class and up to about 60 % on the fastest one, and the per-card reads can't see it either. Read the perf report's raw times after an engine change.

Each card's budget is 4 ms, or its written exception in `scripts/lib/frame-budget.ts` (`LIVE_EXCEPTIONS`, owner-approved only; the bench reads the same table). The verdicts:
- **✓** under the budget.
- **⚠** over the budget, under budget × 1.25 (`GATE_MARGIN`): a warning annotation on the run, never a failure.
- **◦** a card on `WARN_ONLY` (over budget on `main` when the gate landed, each with its issue), under its own ceiling. A ceiling is the card's highest read on the gate's runs × 1.25, so a warn-only card can't get slower unseen. Delete the card from `WARN_ONLY` once the gate reads it under budget; the log lists the ones that pass now.
- **✗** past its fail line (budget × 1.25, or its `WARN_ONLY` ceiling) on its first run and on two re-runs (the best of three counts): the job fails with an error annotation naming the card.

The last lines are a self-test, where the lightest card plus a busy wait worth three times its fail line must come out ✗, so a green run also shows the gate can fail on that runner, and the drift check. The gate fails only with `CI=true` (GitHub sets it) or `DOT_TIMING=strict`; on a laptop it prints the same verdicts and exits 0.

**The baseline.** A new card has no baseline: it is timed and judged, it just doesn't count toward k. To regenerate the file, after a change that moves every card on purpose or to add new cards, dispatch CI with `-f frame_baseline=true` and download the `frame-baseline` artifact into `scripts/lib/`. That run writes each card's raw median with k fixed at 1, so the file is in that runner's own ms. It refuses to write on a runner outside the slower class (reference loop speed 0.75 to 0.87, printed on the log's second line), so the units stay those of main's perf report: dispatch again until one lands there. It also refuses `--only` and any run off a runner.

**Reading a failure.** Open the `frame budget` job. The error annotation names the card, its reference ms and its line. The log's second line gives k, the loop speed and the drift; then every card slowest first with its raw ms and baseline, and all three runs of a card that went over. `pnpm exec tsx scripts/frame-gate.ts --only <id>` judges that card and still times the k cards, so k is read the same way, though a laptop running other work reads noisier than a runner (`--secs 4` for a quick look). A card slows when its layers or sample cost grows: profile it with `pnpm bench --cards all` and its area script. Don't raise the margin or a ceiling, or add a card to `WARN_ONLY`, to get a PR green; a new exception is the owner's call.

### Card PRs in a browser
`card-tap` (`scripts/site/card-tap.ts`) opens a board, clicks a card and reads what the page spends per frame, with the `worker` flag off so the card samples and draws inside the clock's animation frame. The window starts just before the click, and the median and p95 are over the frames that drew. Every file under `src/widgets/boards/` (and `src/game/mini/`, `src/game/pinball/`) picks it in `affected.ts`, and the build job passes the boards the PR's files reach as `CARD_BOARDS` (`affected.ts --boards`, through the imports from each board's entry in the manifest). The plan is in `scripts/ci/card-tap-plan.ts`:
- up to six boards (a card PR): each board, then each of its animated cards on its own page, clicked and timed alone;
- more than six (a bulk PR, e.g. a shared kit that reaches eleven boards): each board with one card, so the probe stays inside its timeout;
- none (a full run): every board with its first animated card.

Its `secs` in `probe-list.ts` comes from that plan (8 s, 4 s a board, 3.5 s a card), so a partial run, and a `repeat` dispatch, pack it by what it will do. It fails on a name in `CARD_BOARDS` that is no board, a page error, a board that draws no card, or an animated card that draws nothing from the click on. The times are a report in the job summary (a runner draws in software). `affected.ts --check` (in the typecheck job) fails when a manifest board yields no entry file (the reader wants the id and its `import('./boards/…')` on one line), or a board file reaches no board or doesn't pick `card-tap`. To run it for chosen boards, dispatch the `probes` workflow with `-f probes=card-tap -f boards=kinetic,desk`.

### The bench
`pnpm bench` reads each board's mount and frame time against the budgets in `docs/MASTER-PLAN.md` §6 (8 ms per board frame, 4 ms per live card). Its frame runs sample into a `DotBuffer` (`sampleLayersInto`), the path the site draws live cards with (#339). `BENCH_PATH=object pnpm bench` times the old path, one `DotInstance` per dot, for a comparison. Mount runs build `DotInstance[]` on both paths, as a static card's first draw does. Frame runs follow the clock: 6 s of warm-up frames at the card's fps, then the median of 12 s of frames (#340), so a loop's cache is warm and a hold or a sweep can't fill the window.

The board frame counts the cards a viewport keeps live (#416): DotCanvas sleeps a card more than 64 px off screen, and the clock stops in a hidden tab. `scripts/lib/viewport.ts` models the grid at 1280 × 800 and on a 390 × 844 phone (columns per density, the rows the live band touches), and a board's frame is its worst run of rows on either. `BENCH_FRAME=window pnpm bench` budgets the read before #416, the worst 20 consecutive live cards; the table prints both.

The bench times sampling in Node. Two probes read the rest in Chrome, as reports:
- `viewport-frames` opens SQUARES and SCENES at both viewports, scrolls each row to the top, and reads what the page spends per frame, with the sample worker on (the site as shipped: the main thread's frame and the frames each card gets back) and off (every card sampled and drawn on the main thread). It fails when a card off screen asks for frames, or when the bench's viewport model no longer matches the page.
- `card-time` times each card's sample and its Canvas draw apart, at the site's backing scale. A card whose draw costs more than its sample shows only here. It also times `sq-ammann`'s draw with the split fill of #434 (off on the site; `--split` picks the cards), and `--sweep` adds a sweep of split sizes for `--parts` cards (slow, not in CI). The last line reads `chrome://gpu`: on a runner the canvas is software only.

The `perf report` job in `ci.yml` runs it on every push, PRs included, and on a dispatch. It is a report: the board frame and mount reads are noisy on a runner, and the live-card budget is the gate's job. To read a branch, dispatch CI there, more than once, and compare the runs:
```bash
gh workflow run ci --ref <branch>
gh run list --workflow ci --branch <branch> --limit 3
gh run view <id> --log --job <perf report job id>     # the card and board tables
```
Don't time boards on a laptop that runs other work.

## SEO audit
An on-demand audit with free tools, on a runner (`.github/workflows/seo-audit.yml`):
```bash
gh workflow run seo-audit --ref <branch> [-f live=true]
```
It builds the branch once and serves `dist/` with `vercel.json`'s redirects, rewrites, headers and 404 page (`scripts/site/serve.ts`, so a broken link gets a real 404 instead of the home page). In parallel, five Lighthouse shards run through `scripts/ci/lighthouse.ts` (with a cached CLI binary) while one job runs the W3C Nu checker and lychee (both cached) on every sitemap page. `live=true` adds five Lighthouse shards on the production site. A summary job merges the shards (`lighthouse.ts --merge` and `scripts/site/seo-audit.ts`) into the run summary and the `seo-audit` artifact. It is a report, not a gate: `scripts/site/seo-check.ts` in CI holds the fixes in place.

## Live sweep
Every page in the live sitemap, measured on mobile, with one table of the slow ones (#786). It runs on Sundays at 05:10 UTC, and any time you ask:
```bash
gh workflow run seo-audit -f sweep=true
```
It lives in `.github/workflows/seo-audit.yml` and builds nothing. A branch name in `--ref` only picks the version of the scripts, since the pages are always the live ones.

**Where to read it.** The `rank` job's summary has the table, what got worse since the last sweep, and any page it couldn't measure. The issue "Live sweep: the slow pages" holds the latest full table. The workflow rewrites that one issue each time and never opens a second. It is a report, so a slow page never fails anything. The run is red only when it measured under 90 % of the pages. Such a run leaves the issue alone, and the next sweep doesn't compare with it.

**How it runs.** One job reads the sitemap and splits it into jobs of about 40 pages. At most five of them run at a time, so PR runs keep most of the 20 runners. Each job:
1. Loads `/` twice and reports neither. The first page of a job reads a false high TBT, and the second load tells how fast the runner is.
2. Measures each of its pages once (about 7 s, performance only).
3. Uses the time left for second looks: pages that gave no number first, then pages over a limit, worst first, up to three runs each. The table shows medians.

A full sweep takes about 15 minutes in 10 jobs.

**The time limit.** A job measures for ten minutes (`-f sweep_minutes=1` to `15`). Near the end it starts no new page, prints what it has and names the pages it didn't reach. The rows are also saved after every page, so a killed job keeps them. The `probes` Lighthouse job and the audit's shards stop the same way, through `lighthouse.ts --budget`.

**The limits** are LCP over 1.5 s, TBT over 300 ms and CLS over 0.01 (`LIMITS` in `scripts/ci/lighthouse-sweep.ts`). They come from two sweeps run back to back on 2026-12-16, which listed 25 and 26 of the 361 pages. LCP has a gap there: 350 pages at 1.2 s or less, none from 1.2 to 1.5 s, 11 above. TBT over 300 ms caught 14 and 17 pages, and the limit sits 100 ms above the 200 ms that Lighthouse calls good, since three runs of one page can differ by that much. No page shifted by more than 0.002, so 0.01 catches any new shift. About one page in ten is over a limit on its first run, and up to a third of those drop off when measured again. When three or more pages are only over on LCP and have the same LCP element, they share one row, since they likely have one cause.

**Runner speed.** GitHub's runners differ: Lighthouse's own CPU benchmark reads 2,500 to 4,250 on them, and the same page read 183 ms of TBT on a fast one and 526 ms on a slow one. So each job sets Lighthouse's CPU slowdown from its runner's benchmark (4x at 3,000, more on a faster one). Before that, two sweeps 25 minutes apart called 8 pages worse for TBT alone; with it, none. It also means a sweep's TBT can differ from the `probes` run's, which always uses 4x.

**Worse since last time** means over a limit on each of three runs, and up by at least 20 % and 300 ms (LCP), 50 % and 150 ms (TBT) or 20 % and 0.01 (CLS). Smaller moves are noise between two sweeps. The report also gives the middle page's LCP and TBT then and now, so a slide of the whole site shows even when no page crosses a limit. The numbers come from the last full sweep's `live-sweep` artifact, kept for 90 days.

**To explain a listed page,** download `sweep-<n>`: it has the Lighthouse report of that page's typical run. Reports of pages under the limits and traces are not kept. The summary ends with a `probes` command that measures the five slowest pages again with traces. Set `MSYS_NO_PATHCONV=1` before you paste it into Git Bash.

`scripts/verify/lighthouse-sweep.ts` checks the splitting, the time limit, the ranking and the comparison without a browser.

## The first harness (historical, 2026-08)
> The commands below are outdated (npm, module counts). Use the section above.


### Automated
```bash
npx tsc -b              # 0 errors required
npm run build           # vite build must succeed, ~103 modules, ~230KB
npx tsx scripts/verify.ts
# or Node 22+: node --experimental-strip-types scripts/verify.ts
```
`scripts/verify.ts` checks:
- `quantize` ladder (5 steps → 0 / 0.25 / 0.5 / 0.75 / 1, clip, steps<2 bypass)
- Poisson-disc `poissonDiscPoints(100,100,12,seed)` minDistance ≥12 and deterministic + `scatterField` near/far
- `sumOfSinesAmplitudes` vs `ecgAmplitudes` bounds, motion with `t`, variance separation, `traceField`/`amplitudeField` thin vs bar

### Manual visual — Board vs `public/images/*` at density 4

Open `/` → BOARDS tab. For each board below, open the matching reference in `public/images/` side-by-side at 100% zoom. Density 4 is the reference pitch (`dot480.gridPx`).

#### Henry (DOT/480 OLED) — `public/images/henry-example-interface-system.png`
- [ ] Clock card shows current time glyphs (re-renders on minute tick, not frozen at build)
- [ ] Album Art disc is dense (48×48, pitch 3) with visible spiral groove, not flat 4px
- [ ] Weather / Fitness / Messages cards match grey-scale tone bands (faint/mid/idle) at 5 quantize steps

#### Deerflow 12 (3×4) — `public/images/HQL*.jpg` (any Deerflow 12 screenshot)
- [ ] Grid is exactly 3 cols × 4 rows (12 cards), gap = `var(--spacing-cardGap)` (18px)
- [ ] Dense cards (albumArt 48×48) appear smaller pitch than clock/timer (check inspector: 3px vs 5px)
- [ ] ≥3 cards visually compared to reference screenshot (e.g., deviceOverviewDonut, ecgMonitor, moistureLeafRings) — ring thickness and trace linewidth within 1 dot of reference
- [ ] Warm theme path: switch WORKSPACE → `DEERFLOW MOSAIC` then BOARDS — boards adopt same theme (single accent `{colors.dotActive}`)

#### Mosaic / Metro / Ride — spot-check at least 1 board
- [ ] `deerflowMosaic` board title and dot color shift warm (dotIdle #9a958f vs #8A8F98) when theme toggled
- [ ] ≥3 additional cards vs any `public/images/HQ*.jpg` pass moiré/blur check (Bayer path uses `boxBlurField(lum,1)`; Floyd path sharp)
- [ ] Squircle: inspect `.dot-card` → `border-radius: calc(var(--card-corner-exp)*4px)` with `:root --card-corner-exp:4` (16px); not hard-coded `16px`

#### Fail = block
Typecheck failure, build failure, or any checklist box unchecked blocks merge. No screenshot diff tool required — human side-by-side at density 4 is the harness.
