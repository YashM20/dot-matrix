# DEPLOY: shipping the site

The site is a static build: `pnpm build` → `dist/`. It is hosted on **Vercel**, connected to the GitHub repo:
- every push to `main` deploys production;
- other branches don't deploy (`git.deploymentEnabled` in `vercel.json`), so PR pushes spend none of the Hobby plan's 100 deploys a day;
- a PR gets a preview only with the `preview` label: `.github/workflows/preview.yml` deploys it when the label is added and on each push after, and comments the URL. It needs the repo secrets `VERCEL_TOKEN` (vercel.com/account/tokens), `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` (Project → Settings → General, or `.vercel/project.json` after `vercel link`).

CI (`.github/workflows/ci.yml`) only checks and builds; it does not deploy. Host config lives in `vercel.json`.

## CDN budget
The Vercel team is on the free plan: 1,000,000 CDN requests per 30 days. Going over pauses every project on the team, the other sites too. Visitors use a few thousand a day. In December 2026 our own CI live sweeps used most of the rest: one sweep of every page costs about 50K.
- CI measures local builds. Nothing loads the production site on a push, a PR or a schedule.
- A person may load production by hand, on a manual dispatch only, at most 20 pages or audits a run (about 4K requests). Scripts go through `scripts/lib/production.ts`, which refuses unless `DOT480_PRODUCTION_LOADS` approves the count, and every Chrome a probe starts can't resolve the team's hosts. `scripts/verify/production-loads.ts` in `pnpm check` holds this for every workflow and script.
- `.github/workflows/cdn-usage.yml` reads the team's usage from the Vercel API every day. At 50 % it opens or updates the "CDN budget" issue, and at 80 % its run fails. It needs the `VERCEL_TOKEN` and `VERCEL_ORG_ID` secrets, and its run fails when it can't read the usage.

## What the build produces
| Path | From | Notes |
|---|---|---|
| `dist/index.html`, `dist/assets/*` | `vite build` | Hashed chunks: one per board (`src/widgets/manifest.ts`), one per non-board view, plus the sample worker. |
| `dist/blog.html` | `vite build` (second entry) | The blog (`src/blog/`): the index and every post, the "Ditherpunk for UI" essay included. Visitors get the per-page copies below; `vercel.json` redirects `/essay`, `/essay/` and `/essay.html` to `/blog/dot-matrix-essay/`. |
| `dist/blog/index.html`, `dist/blog/<slug>/index.html` | `scripts/site/postbuild.ts` | Copies of `blog.html` with each post's title, description, canonical, OG/Twitter tags (`og:type` article) and JSON-LD (BlogPosting, CollectionPage for the index). Images: `public/og/blog/<slug>-social.png`, else `/og/default.png`. `scripts/site/seo.ts` then puts each post's top (the bar, its line and its hero as a data URI) into the HTML, so it paints before the scripts run (`scripts/site/post-top-html.ts`, #779). |
| `dist/<board>/index.html` | `scripts/site/postbuild.ts` | A copy of `index.html` with that board's `<title>`, description, canonical and OG/Twitter tags (`src/site/meta.ts`). Crawlers get the right preview for `/light/`. The app opens the board from the path. |
| `dist/og/<board>.png`, `dist/og/default.png` | `scripts/site/postbuild.ts` → `scripts/og.ts` | 1200×630, one hero card per board (the first card without live media; override in `HERO`). |
| Static roots, JSON-LD | `scripts/site/seo.ts` | Each board, widget, home, blog and lab page gets a plain block in its root `<div>`: an `<h1>`, the blurbs and links (board → every card's `/widget/<slug>/`, widget → its board, home → every board). Markdown posts carry their whole text. The block is visually hidden while the app loads and shown when scripts are off; `createRoot` replaces it on mount. Home gets `WebSite` JSON-LD, each board a `CollectionPage` with its cards as `hasPart`. |
| `dist/sitemap.xml`, `dist/robots.txt` | `scripts/site/seo.ts` | One URL per canonical page: home, boards, about, widgets by slug, blog, posts, lab (only while the `lab` flag is on at build time), privacy, terms. robots.txt allows everything and names the sitemap. Both need the absolute origin below; without one the sitemap stays root-relative and robots.txt names no sitemap. |
| `dist/404.html` | `scripts/site/seo.ts` → `scripts/site/notfound.ts` | The dot 404 (drawn by the engine at build time, no script) with links home and to every board. Vercel serves it with status 404. |

The post-build step runs from the `site-postbuild` plugin in `vite.config.ts`, and the SEO step right after it. `SITE_POSTBUILD=0` skips both. `npx tsx scripts/site/postbuild.ts --no-og` reruns only the pages; `npx tsx scripts/site/seo.ts` reruns the SEO step (its inserts sit between `<!-- seo -->` markers, so a rerun replaces them). `scripts/site/seo-check.ts` checks the result (CI runs it after the build).

**Absolute OG URLs.** `og:url` and `og:image` are made absolute from an origin. Most link unfurlers (Slack, X, iMessage) need absolute image URLs. The origin is chosen in this order:
1. `SITE_URL`, if set. Use this for a custom domain: set it in Vercel → Project → Settings → Environment Variables.
2. Otherwise `https://$VERCEL_PROJECT_PRODUCTION_URL`, which Vercel provides during its builds.
3. Otherwise, as in local builds, the tags stay root-relative. The CI builds (`ci.yml`, `probes.yml`, `seo-audit.yml`) set `SITE_URL` to the repo variable or the production origin.

In the browser, the app rewrites these tags as you move between boards and widgets (`src/site/show-meta.ts`, which loads the words on the first move: a built page already has its own). There the origin is always the production domain (`SITE_URL` in `src/site/meta.ts`), never the address the page was opened on, so a preview or another alias never names itself as the canonical page. A build with a different home sets `VITE_SITE_URL=https://<host>` next to `SITE_URL`.

**Other tags.** Every page carries `og:image:alt`, `twitter:image:alt` and `og:locale` (`en_US`). Board descriptions lead with the board's blurb (`src/widgets/blurbs.ts`). A widget page for a card that doesn't exist is marked `noindex`. There is no `twitter:site`: the site has no X account yet.

## Deep links
- `/<board>/` (for example `/light/`) is the shareable form.
- ABOUT is `?about` on the current board's path. MAKE is `?make=<tune|compose|code|draw>` (for example `/light/?make=compose`) only while the `make` flag is on; with it off, a MAKE URL opens the home board.
- BROWSE is `/browse/`, with optional filters `?in=<board>`, `?tag=<tag>` and `?q=<words>`. The filters are checked against real boards and tags and capped, and other views drop them.
- The address bar follows every board and view, and each change is a history entry, so Back and Forward work. The URL forms live in the pure resolver `src/site/views.ts`; `syncUrl` in `src/site/paths.ts` writes them, and the first render only normalises the URL.
- Old forms resolve through the alias table in `views.ts` (checked by verify): `?board=<id>` folds into the path, and `?tab=workspace|studio|dots|draw|log|gallery` map to the new views. `?card=<id>`, `?make=code&p=…`, `?skin=` and `?pro=1` are kept. `?flags=`, `?worker=` and `?clack=` no longer do anything: flags are never set from the URL (and the `clack` flag is gone).
- Old ids resolve through `boardAliases` (`/glyph/` opens `/lock/`).
- Links to the blog must be root-absolute (`/blog/`, `/blog/dot-matrix-essay/`): a relative link breaks under `/<board>/` paths.
- Routing (`vercel.json`): redirects first, then real files, then rewrites, else `404.html` with status 404. Vercel reads a `source` exactly (case-sensitive, no optional trailing slash), so routes list both slash forms. Only the app's own route shapes fall back:
  - `/<board>` (no slash) rewrites to `/<board>/index.html`; the board ids are listed in the rule, so **a new board adds its id there** (`seo-check.ts` fails until it does). `/<board>/` is a real file.
  - `/widget/<key>` (no slash) rewrites to `/widget/<key>/index.html`, the card's built page. Every card has one by slug and by uid, so a key with no page 404s (#540). Old slugs redirect before that (`cardAliases`, retired cards, `glyph-*`). A key with a capital letter (`/widget/Timer/`, with or without the slash) rewrites to `/index.html` instead, since the app lowercases keys; no built page has capitals. There is no `/@<scope>/` route until a scope exists.
  - A short link `/<uid>/` is the card's built page (`dist/<uid>/index.html`), and `/<uid>` (no slash) rewrites to it, so an id no card has 404s instead of opening the home page (#597). Retired cards' uids redirect before that. A uid-shaped key with a capital letter (`/8VW39PNX`, with or without the slash) rewrites to `/index.html`, so a short link typed in capitals still reaches the app's own resolver (an unknown one gets the app's noindex missing page). `scripts/site/short-links.ts` checks every id in `ids.json` and a few hundred unknown ones with no build.
  - `/about/` is a real file (About's own page). `/about` and any-case forms (`/About/`) rewrite to it; a redirect there would loop, since a source can match the slashed form too. The old `/?about` (and `/index.html?about`) redirects to `/about/` in one hop, keeping its query (`/about/?about`; the canonical is `/about/` and the app tidies the address bar). Old `/widget/glyph-<x>/` card links redirect to `/widget/lock-<x>/`.
  - `/browse` and `/browse/` redirect to `/` (the home page is ALL, #315); no browse page is built.
  - `/blog/<slug>` (no slash) rewrites to the post's built page, `/blog/<slug>/index.html`; an unknown post 404s. A post behind a release flag (`FLAGGED_POSTS`, `src/blog/posts.ts`) that the build left out rewrites to `blog.html`, both slash forms, so turning the flag on in the browser still opens it; `seo-check.ts` keeps that rule in step with the list. `dist/blog.html` is noindex, so a hidden post's URL never gets indexed, and the post stays out of the sitemap and the blog index until its flag is on by default (then its own page is served before the rewrite). `/lab`, `/privacy`, `/terms` rewrite to their pages.
  - Board aliases redirect (`/glyph/` → `/lock/`, permanent). A new alias in `boardAliases` adds its redirect.
  - Anything else 404s: `/nope/`, `/light/extra`, a missing asset, the reserved segments with no route yet (`/w/`, `/embed/`, `/r/`, `/oembed/`). Give a new route its rewrite when it lands.
  - `seo-check.ts` plays `vercel.json` against `dist/` for every shape above and checks the app opens the right view on the ones that fall back.

## Feature flags
Release flags live in `src/site/flags.ts`, one registry entry each (`id`, `default`, and its description as the line comment above it). Pro (`?pro=1`, `src/site/pro.ts`) is a visitor preference and stays out of it. A flag's value, each step overriding the one before:
1. the registry default;
2. the build value, `VITE_FLAG_<ID>`: `on` or `off` (`1` / `0` work too);
3. the browser's saved overrides, `localStorage['dot480:flags']`.

The URL never sets a flag, so a visitor can't turn a feature on by editing a link.

**Try a flag in one browser.** Open the site or a preview, open the DevTools console (F12), and run:

```js
localStorage.setItem('dot480:flags', JSON.stringify({ xray: true }))
```

Reload. The object can hold several flags, `{ xray: true, worker: false }`, and only this browser on this domain sees them. `localStorage.removeItem('dot480:flags')` and a reload go back to the build's values. There is no flag UI on the site.

`VITE_FLAG_<ID>=kill` turns the feature off for good and leaves its lazy chunks out of the build. No saved override brings it back. Use it when a feature should not ship at all, and `off` when it should stay testable from the console.

| Flag | Default | Build variable | What it gates |
|---|---|---|---|
| `xray` | off | `VITE_FLAG_XRAY` | X-ray: the card's ⓘ overlay and the inspector (and their styles), the dock button and TOOLS tile, the widget page's X-RAY pill and menu item, the intro line's "press X-RAY", X / ⇧X, the palette action, the shell's `xray`. |
| `worker` | on | `VITE_FLAG_WORKER` | Sampling in the web worker. |
| `analytics` | on | `VITE_FLAG_ANALYTICS` | PostHog analytics (opt-in): the consent banner, the TOOLS tile and the palette's two commands. Does nothing without `VITE_POSTHOG_PROJECT_TOKEN` (see Analytics below). `kill` leaves `posthog-js` and the banner out of the build. |
| `likes` | on | `VITE_FLAG_LIKES` | The like button on widget pages and gallery programs (#169). It stays hidden while the likes API answers 404, which it does until the store and its secrets are set (see Likes below). `vite dev` and `vite preview` answer every `/api/` path with 404, so local runs show no button. |
| `make` | off | `VITE_FLAG_MAKE` | MAKE, the editor: the MAKE tab (header and phone), the palette places and remix actions, the shell's `remix` and `studio`, the cards' and widget page's REMIX, and the MAKE links in About, the changelog and the essay. Off, a MAKE URL (`?make`, `?tab=studio`, …) opens the home board. |
| `split` | off | `VITE_FLAG_SPLIT` | Draw big SQUARES fills in chunks (#434, #519): the canvas renderer cuts a squares fill of 1024 dots or more into fills whose pixels never meet, on the main thread and in the sample worker. Off draws one fill. Faster in Chrome's software canvas, with small edge-pixel changes; on a GPU canvas it is unmeasured. The palette's Pro renderer rows switch it for this browser. |
| `lab` | off | `VITE_FLAG_LAB` | The lab: its links in the header, footer, TOOLS, About, the changelog and the blog nav, and its sitemap entry (read at build time). Off, `/lab/` goes home, and the lab page says `noindex` either way. |
| `draftposts` | off | `VITE_FLAG_DRAFTPOSTS` | Draft blog posts (`flag: 'draftposts'` in `src/blog/posts.ts`) before the owner has read them. Off, a draft leaves the blog index, the palette, the sitemap and the built pages; its URL opens the index, as a flagged post does. Turn it on in a browser to read one. Not the blog's `?drafts` URL parameter, which only shows undrawn figures. |
| `ambient` | off | `VITE_FLAG_AMBIENT` | Ambient mode (#667): `?ambient` shows today's card full screen (`?ambient=<card>` a given card), with the palette action and the ABOUT link. Off, `?ambient` does nothing and neither entry point shows. |
| `builtframe` | off | `VITE_FLAG_BUILTFRAME` | A card page's first live frame from its HTML (#794, a prototype): the build samples each live card's frame at t = 0 and writes it into the card's page, and the page draws those dots instead of sampling them. Read at build time too: a page built with it off carries no frame, so a browser's saved override alone does nothing. |

**Per environment on Vercel.** Set the variables in Vercel → Project → Settings → Environment Variables and tick the environments each one applies to (Production, Preview, Development). They are read at build time, so a change needs a redeploy. For example, to keep X-ray off in production and on for PR previews, add `VITE_FLAG_XRAY=on` for Preview only. With no variable set, every environment uses the registry default. Local builds read `.env.local` or the shell: `VITE_FLAG_XRAY=kill pnpm build`.

`pnpm verify` checks that every flag in the registry has a row in the table above.

## Analytics (PostHog, #151)
- **The key.** `VITE_POSTHOG_PROJECT_TOKEN` (the project's public `phc_…` token), set in Vercel for Production only, then a redeploy. It is never committed. With no token (local builds, CI, forks, previews) the analytics code is left out of the build and the banner never shows. A probes dispatch with `-f consent=true` builds with a stand-in token, so Lighthouse sees what a new visitor gets.
- **Consent first.** Nothing loads, is sent or is stored until the visitor clicks Allow on the banner. The banner shows on the first page, after the page has settled and the visitor's first key, tap or scroll: Chrome stops picking the page's largest paint at that input, so the banner is never the LCP element (#757). Global Privacy Control or Do Not Track keep it off with no banner. The choice is `localStorage['dot480:analytics']` (`on` / `off`); TOOLS › ANALYTICS and the palette's "Analytics: on / off" change it. Off calls `opt_out_capturing()` and `reset()`, then deletes PostHog's keys.
- **What loads.** `src/site/analytics.ts` is the only first-load part. After Allow, `posthog-js/dist/module.slim.no-external` loads as its own chunk: event capture only, with no remote scripts, toolbar, recording, surveys or `/flags` call.
- **The proxy.** Events go to `/ingest` on this site. `vercel.json` rewrites `/ingest/static/*` to `us-assets.i.posthog.com` and `/ingest/*` to `us.i.posthog.com` (US cloud), first in the list, so the CSP's `connect-src` stays `'self'` plus the Live board's hosts.
- **What is sent.** One page view on load and one per navigation, with query strings cut to `board`, `tab`, `make`, `card` and `about` (so no `?p=` program, `?d=` drawing or `?flags`) and referrers cut to their origin. Events: `card_action`, `link_copied`, `link_shared`, `board_changed`, `palette_command`, `shell_command` (the command's name), `theme_changed`, `skin_changed`. Their properties are ids only (`src/site/analytics/sanitize.ts`). Anonymous: no `identify`, `person_profiles: 'identified_only'`.
- `scripts/site/analytics.ts` (in `pnpm check`) runs the real modules and `posthog-js` against a fake browser and a mocked `/ingest`; `scripts/site/analytics-browser.ts` does the same in Chrome on a build made with a fake token.

## Headers (`vercel.json`)
- `/assets/*`: `Cache-Control: public, max-age=31536000, immutable`. File names are content hashes.
- `/og/*`, `/images/*`: 1 day.
- HTML uses Vercel's default (revalidate), so a deploy shows up at once.
- Every path gets one header block, `/(.*)`. There are no exclusions: a lookahead in a `source` drops the headers for every path it matches, including deep paths the SPA fallback serves (issue #141). The block sets:
  - `Content-Security-Policy` (below);
  - `X-Frame-Options: SAMEORIGIN`, for browsers that predate `frame-ancestors`;
  - `Cross-Origin-Opener-Policy: same-origin`: a page this site opens, or one that opens it, gets no `window.opener` handle. Nothing here uses `window.opener` or a cross-origin popup, and outbound links already use `rel="noreferrer"`;
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains` (two years);
  - `X-Content-Type-Options: nosniff`;
  - `Referrer-Policy: strict-origin-when-cross-origin`;
  - `Permissions-Policy`: camera, microphone, accelerometer and gyroscope allowed for `self` (the mirror board's camera, the audio cards, tilt), and `geolocation`, `payment`, `bluetooth`, `usb`, `serial`, `hid` and `display-capture` off.
- The CSP covers the Lab too. `/lab/motion-lab.html` loads its script from `/lab/motion-lab.js`, so it needs no inline grant.
  - `script-src 'self'` plus one sha256: the no-flash theme boot script (`src/site/theme/boot.ts`), inline in every HTML entry. `scripts/site/theme.ts --write` keeps the hash current. No other inline scripts and no eval. Field IR builds code with `new Function` only in Node (scripts and parity tests); in the browser it runs the closure tree, so pages make no eval attempt (#204).
  - `worker-src 'self' blob:`: the sample worker, the Field IR sandbox worker and the audio scheduler's timer worker.
  - `style-src 'self' 'unsafe-inline'`: React style attributes.
  - `img-src`/`media-src` allow `data:`, `blob:` and `mediastream:` (exports, camera).
  - `connect-src`: `'self'` and the live data APIs (Open-Meteo, GitHub, the contributions API, NOAA SWPC's Kp feed, and the world board's ISS and USGS feeds). No WebSocket sources: the live board's now-playing card reads the page's Media Session and same-origin pushes, and no URL parameter can name a host (#147 removed `?np=`).
  - `frame-ancestors 'self'`: only this site can frame its pages. An embed route would need its own header block with its own `frame-ancestors`.
  - `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`.
  - WebCodecs and `getUserMedia` need no CSP grant.
  - **Add any new external API to `connect-src`**, or the fetch is blocked in production only.
- `Content-Security-Policy-Report-Only` carries Trusted Types: `require-trusted-types-for 'script'; trusted-types dot480-svg default`. The two policies live in `src/lib/trusted.ts`: `dot480-svg` for the SVG renderer's markup, `default` for `new Worker(...)` on this origin's files and blobs. Our pages run clean with it enforced. It stays Report-Only because BotID's challenge script, which Vercel serves and loads with the like button, writes a plain string to an iframe's `srcdoc`; enforced, that write would fail and could break every like. Once BotID stops doing that, moving the two directives into the enforced CSP is a one-line change in `vercel.json`, and `headers.ts` already accepts it there.
- Local tooling is unaffected: `vite` dev and `vite preview` don't apply `vercel.json`, so Vite's hot-reload socket keeps working. The theme probes (`scripts/site/theme-boot.ts`, `theme-picker.ts`) serve `dist/` with the CSP from `vercel.json` on `127.0.0.1`, and the page itself opens no socket. Under `npx vercel dev` the CSP applies and blocks the hot-reload socket, so reload by hand there.
- `scripts/site/headers.ts` (in `pnpm check`, and again in CI after the build) reads `vercel.json` and fails if any page, board, widget, blog, legal or Lab path (a deep `/lab/motion-lab/x` included), or any HTML file in the repo or in `dist/`, would miss one of these headers. It also checks the CSP and Permissions-Policy values above, that the Trusted Types directives name exactly the policies `src/` creates, and that every inline script in the HTML pages has its sha256 in `script-src` with no stale hash left over.
- `Speculation-Rules: "/speculation-rules.json"` (#347) sits in the same block, so every page names the rules file in `public/`. Chromium then prefetches, on hover (`moderate`), the documents for the blog, privacy and terms links, and for ABOUT outside the app (inside `#root` ABOUT opens in place and loads no document). It never prerenders: a prerendered board page would call the likes API, start analytics and open WebGL contexts for a page nobody opened. It skips `/api/`, `/r/`, `/ingest/`, card pages (the runtime prefetch in `src/site/prefetch.ts` loads their chunk), the lab, boards and any link with a query (flags, MAKE, remix, share). A header keeps `script-src` as it is: an inline rules script would need a hash. The file is served as `application/speculationrules+json`, which Chromium requires. `scripts/site/speculation.ts` checks the header, the content type and the rules on sample links (from `headers.ts`, and from `perf-check.ts` on `dist/`).
- No COEP: nothing uses `SharedArrayBuffer`, and COEP would block the cross-origin API responses. Add it only if a feature needs cross-origin isolation (for example threaded WASM).
- No CSP report endpoint: Report-Only violations show only in the browser console. `scripts/site/csp-browser.ts` serves the build with these headers, walks the pages as a visitor would, and fails on any CSP or Trusted Types violation.

## CI (`.github/workflows/ci.yml`)
CI runs once per push: on `pull_request` for PRs (a new push cancels the old run) and on `push` for `main`. These jobs run in parallel:
1. **typecheck + lint:** the parts of `pnpm check:code` (tsc, oxlint, file size, headers, URLs, analytics), the CSS token lint and the registry check, all at once through `scripts/ci/parallel.ts`;
2. **verify (1/3) to verify (3/3):** `pnpm verify --shard k/3`, its groups (`scripts/verify/groups.ts`) split by cost over three runners, each part on 4 worker processes, then its groups with wall-clock checks one at a time with nothing else running, so their times read as on an idle runner. With the job above and the prose checks, that is all of `pnpm check`;
3. **card state:** `scripts/verify/card-state.ts` (#565), about 60 s, so it runs on its own runner beside the verify parts (it is not in `pnpm verify`);
4. **build + site checks:** `vite build` (the widget OG images come from a cache keyed by their renderer and the goldens), the bundle budget (`scripts/site/size.ts --check --modules 80`: first-load JS ≤ 150 kB gz, then its 80 biggest source modules from the build's module report, `scripts/site/size-modules.ts`), the registry, theme, header, SEO and page-speed checks on `dist/` (`scripts/site/perf-check.ts`: one render-blocking stylesheet per page, fonts, cache headers, image sizes, the blog hero preload, the lazy view placeholder), and `golden --check`, all at once after the build, then the `site` artifact upload;
5. **frame budget:** `scripts/frame-gate.ts`, the live-card frame budget (#522, `docs/HARNESS.md` › Frame budgets in CI);
6. **mcp + react doctor:** `pnpm typecheck` and `pnpm test` in `mcp/`, then `pnpm react-doctor` (settings in `doctor.config.ts`, #210) as a report step that can't fail the job;
7. **perf report:** `pnpm bench` (frames on the buffer path the site draws, #339), on every push and PR, report-only;
8. **prose checks:** `pnpm check:prose` (credits, prose lint, changelog fragments), the probe map and both key checks. It runs on every push, with no pass marker, and starts at once instead of after the `check tree` job (#787).

The `check + build` job passes when jobs 1 to 6 and 8 pass. The `main` ruleset requires it by that name, so don't rename it. It starts first, beside `check tree` (no `needs`), and reads the other jobs' results from the API (#544), so it queues for a runner once (#787), and it fails as soon as one of them fails. A skipped job counts as passed only when `check tree` said so, in the name of a step that succeeded (`Passed before: ,static,verify,`). `scripts/ci/gate-check.ts`, in the typecheck job, runs the gate's shell against made-up job results and checks it fails on every skip nobody vouched for. When `check + build` fails, a small `cancel-on-fail` job cancels the remaining jobs in the run so runners are freed while `check + build` stays red (#564). A new gated job adds its id and name to the job's `REQUIRED` list (`verify=verify (*` takes every verify part). It reads only its own attempt's jobs. After a red run, "Re-run failed jobs" or "Re-run all jobs" both work: a re-run of the failed jobs re-runs the failed and cancelled jobs and the gate, and GitHub lists the jobs that passed before in the new attempt as passed. Re-running one job alone leaves the gate red. When a same-repo PR passes `check + build`, it uploads an artifact `ci-pass-<tree>` for `HEAD^{tree}` of the PR merge ref; on a push to `main`, `preflight` (`.github/actions/check-tree-pass`) checks that the push is a two-parent merge whose second parent matches a completed successful PR run of `ci.yml` on this repo with that artifact, and skips jobs 1 to 7 while `check + build` still concludes `success` (#562). Any mismatch, missing artifact, failed preflight, or API error runs everything, and a nightly schedule (`15 3 * * *` UTC) runs the full suite with no result-cache skip on `main`. A scheduled watchdog workflow (`.github/workflows/watchdog.yml`) runs every 30 minutes with `GITHUB_TOKEN` (`actions: write`) and cancels any non-dispatch run active past 75 minutes since its first job started.

**Pass markers (#559, #787).** Jobs 1 to 6 each have a key, a hash of their inputs (`scripts/ci/job-key.ts`): every tracked file except prose (`changes/`, `docs/` other than `docs/blog/`, the root `*.md` files, and `.github/` other than `ci.yml` and the actions the jobs use), plus Node, the platform and the build env. `DESIGN.md` and `docs/DEPLOY.md` are in the verify parts' keys only, since only verify reads them. A job that passes every step saves an empty cache entry `pass-<job>-<hash>` (the verify parts only when they ran every group).

On a PR, the `check tree` job works out every key in one step and looks the markers up (`.github/actions/job-markers`, `scripts/ci/job-markers.ts`). It needs no setup: the key takes the exact Node version, so it runs the newest Node 22 in the runner's tool cache, the one setup-node picks. A job whose marker exists is skipped before it asks for a runner (the verify parts only when all three exist), and `check + build` counts it as passed. The `check tree` summary lists each marker and the ref that saved it. When that lookup fails, every job starts and looks up its own marker after its setup (`.github/actions/job-pass`), which is a slower skip. When the PR's labels can't be read, the step fails before that, or a job can't work out its key, the jobs run in full.

Pushes to `main`, the nightly run and dispatches never skip on a marker: they run everything and write the markers, and a PR with the `no-skip` label runs everything too (add the label, then re-run all jobs). A PR reads `main`'s markers and its own, never another PR's. A push to `main` that skips because its PR passed the same tree runs no job, so its `record markers` job copies that PR's markers to `main`: only a marker the PR's runs saved, under the key this checkout gives. The next PR can then skip too.

`scripts/ci/job-key-check.ts`, in the prose checks job, proves that a change to any input changes the key, that no job reads a path its own key leaves out, and that `ci.yml` skips each job on its own marker. A job that finds its marker, runs anyway and fails says so in an error line: the same inputs passed before, so a check is flaky or the key misses an input. The frame budget counts a marker hit as a pass: the code is the same, and runner speed is not something a PR changes.

**Verify hits (#825).** The key check proves the key from what each job imports. Verify hits proves it by behaviour: every PR run that would skip jobs re-runs one of the markers it found anyway (`scripts/ci/verify-hits.ts`). The pick starts one marker further on each run number, so eight runs that skip everything audit all eight markers once, and a re-run of the same run picks the same one. It picks only from markers that were found. A verify part re-runs alone, with every group (no `--base`), and the other two parts stay skipped. The job's summary says it re-ran despite its marker. If it fails, `check + build` goes red and the job's error line names the job and the marker: either a check is flaky or the key misses a file the job reads. The cost is one job per PR run that skips anything, so a docs-only PR now waits for that job too.

Timing checks may reuse a pass from another runner. The frame budget and verify's `timing: true` groups measure the runner as much as the code, and a PR doesn't change the runner, so a skip on the same inputs is as honest for them as for any check. They stay in the pick like every job, and the nightly run on `main` runs them in full every day. An audited timing job that fails says a slow runner can do that too: re-run the job to tell.

## Vercel project settings
- **Framework:** Vite.
- **Build command:** `pnpm mcp:bundle && pnpm build` (from `vercel.json`). `pnpm mcp:bundle` builds the hosted MCP server's bundle for `api/mcp.ts` (`docs/MCP-APP.md` › Hosted endpoint).
- **Output:** `dist`.
- **Install command:** Vercel's default, which uses pnpm because `pnpm-lock.yaml` is present.

Local check: `pnpm build && pnpm preview`, then open `http://localhost:4173/light/`. `vite preview` does not apply the `vercel.json` headers. To test those locally, run `npx vercel dev` (the Vercel CLI is not a dependency: npx fetches it).

## Likes (`api/`, #169)
Likes run as Vercel Functions in `api/` over a free Upstash Redis database. With the store or a secret missing, or `LIKES=off`, every likes route answers 404 and the button stays hidden, so local runs, CI and forks need nothing. The rules, the limits and the storage layout are in `api/_lib/` (start at `routes.ts`); `npx tsx scripts/likes/checks.ts` tests them on the in-memory store.

The functions can't import `src/` directly (Vercel compiles each function with tsc and doesn't bundle it), so `api/_lib/gen/site.mjs` is a generated bundle of `src/lib/likes/site.ts`. After changing the IR parser, the share checks, the seed programs or the widget list, run `npx tsx scripts/likes/bundle.ts`; the likes checks fail while it is stale.

**Setup, all on free plans:**
1. Vercel → Storage → Upstash Redis, Free plan, region `us-east-1` (the functions run in `iad1`, set by `regions` in `vercel.json`). Connect it to the project for Production. That adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`; the `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` names work too.
2. Add for Production: `LIKE_COOKIE_KEY` and `LIKE_HASH_KEY` (each `openssl rand -base64 48`, at least 32 characters) and `CRON_SECRET` (`openssl rand -hex 24`). Rotating `LIKE_COOKIE_KEY` signs every visitor out of "remembered" at once. Never rotate `LIKE_HASH_KEY`: it would split every like from its voter.
3. Firewall → add a rate-limit rule: request path starts with `/api/`, 30 requests per 60 seconds per IP, action deny. Requests the firewall denies don't count as function usage.
4. BotID needs the project's OIDC token: Settings → Security → Secure backend access with OIDC federation, on.
5. Nothing to turn on: the `likes` flag is on by default (#200), and the button shows once the API stops answering 404. `VITE_FLAG_LIKES=off` hides it (a build-time flag, so redeploy).

**Switches:** `LIKES=off` makes every route a 404 with no Redis call (flip it if function use climbs). `LIKE_BOTID=off` skips the BotID check if it turns away real visitors. `LIKE_LIMITS` overrides the limits as `name=value` pairs (`vd=40,site=1000,budget=15000`; names and defaults in `api/_lib/config.ts`). During an attack, turn on Attack Challenge Mode (Firewall, free on every plan).

**Budget:** the free database allows 500K commands a month. The API spends at most 15,000 a day (`budget`) on writes and 16,000 (`hard`) on everything, counting every command inside a script as one. A like costs about 32 to 40 commands that way (a card like adds to its TRENDING bucket, below), so the budget pauses likes at about 400 a day, before the 1,000-a-day site cap. An uncached count read costs 4, and the TRENDING read 10. Over budget, likes answer "likes paused" until midnight UTC. The daily job (`crons` in `vercel.json`, Hobby runs it once a day within the hour) releases held likes and keeps the free database from being archived.

**TRENDING (#690):** a card like also adds 1 to that card's count for the UTC day (`lk:t:<day>`, one hash per day, kept 9 days), and an unlike takes 1 from today's count, never below 0. It changes only inside a like that passed every limit, so a day holds at most the site cap's likes. `GET /api/likes/trending` sums the last 7 days and answers up to 4 card uids with at least 3 likes each, cached 10 minutes at the CDN. The site fetches it once the page is idle, keeps the last list in `localStorage['dot480:trending']` for up to 36 hours, and shows the tag on those cards. Builds and goldens never see it.

**Admin:** `scripts/likes/admin.ts` (export, flagged, restore, purge, revoke, recount) runs on your machine with `LIKES_ADMIN_URL` and `LIKES_ADMIN_TOKEN`, the database's REST URL and token from the Upstash console. Keep that token off Vercel.
