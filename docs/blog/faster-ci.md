# Faster CI on free runners

<!-- VISUAL: kind=diagram · what=ci-before-after · notice=one pair of bars per workflow, its wall time before and after (where the after is a range, its slower end) -->

Every pull request on this site runs two workflows on GitHub's free runners. CI type-checks, lints, runs the verify suite, builds the site and times the live cards against their frame budget. The probes workflow opens the built site in headless Chrome, clicks through it and runs Lighthouse.

At the start of December a pull request waited 3 to 7 minutes for CI, and 7 to 12 minutes for the probes when every probe ran. The goal we wrote down in [#544](https://github.com/YashM20/dot-matrix/issues/544) was a first answer in about a minute and a full one in a few, on free runners, with every check that guards something still in place.

This post goes through where the time went, what we changed, what each change bought and what didn't work. Every number comes from a real run.

## Where the time went

The last main push before the work started took 212 s for CI. One job, verify, took 159 s of that. Its main step ran 131 s of checks one after another. Every job also paid 12 to 29 s of setup before it checked anything.

The probes workflow took 485 s. Each of its shards ran a hand-picked set of probes, and they finished anywhere between 47 s and 407 s. A run waits for its slowest shard, so one long probe set the pace for all of them. Lighthouse ran 23 routes in a single job for 429 s.

Then we added the frame budget gate (#527), which fails a live card that draws past 4 ms. CI went to 312 s and the probes to 980 s.

One more wait sat at the very end. The `check + build` gate asked for a runner only after every other job had finished. By then the probe shards held most of the account's runners, so the gate waited up to 236 s for a slot just to report a result.

## Shards balanced by measured time

<!-- VISUAL: kind=diagram · what=probe-shards · notice=the shard bars end between 47 and 407 s before, and between 146 and 183 s after -->

We split each long probe into slices that keep its group name. The mobile boards probe became six slices, the editor eight and the accessibility probe ten. Each slice records how many seconds it takes on a runner, and a small packer fills up to 15 shards so they all end close together. 15 keeps a full run under the free plan's limit of 20 jobs at once.

Most probes now share a 4-core runner two at a time, each on its own port. One static server inside the probe process serves the built site, in place of a `vite preview` per probe. Probes that measure time or frames get a runner to themselves.

The shard spread went from 47 to 407 s down to 146 to 183 s. A full probe run on a PR dropped from 980 s to 272 s, or 226 s when it had the runners to itself. A one-card PR dropped from 440 s to between 130 and 157 s. Across three full runs, all 249 probe executions passed with no flakes.

## Lighthouse in shards

Lighthouse had the same problem inside one job. We split its 23 routes across 4 shards by how long each route takes (the blog index alone takes about 52 s), and cached a pinned Lighthouse install. A full Lighthouse run went from 429 to 447 s down to 167 to 199 s. The SEO audit runs Lighthouse too, now in 5 shards, and it went from 772 s to 181 s.

On a PR, Lighthouse measures 3 routes (`/`, `/henry/` and `/mosaic/`), and only when the PR touches a file those pages load. A one-card PR skips it.

## One CI job became many small ones

<!-- VISUAL: kind=diagram · what=ci-timeline · notice=the CI jobs as bars on one time axis, each from 0 for as long as it ran, before and after, and the gate's wait at the end going away -->

The verify suite was one script running its checks in a row. We split them into 101 named groups (there are 108 now). CI runs them in three parts on three runners, split by each group's measured cost, and inside a part the plain groups run on 4 worker processes. Verify went from 159 s to 58 to 76 s per part.

The parts of the static check now run side by side as well, with the CSS token lint and the probe map check next to them. That job went from 60 s to 28 or 29 s.

The build job had a surprise in it. The React Compiler's Babel pass ran over the whole engine and every widget, and those folders hold no React components, so it only reprinted them. Skipping them and running Babel in worker threads took the build and postbuild from 35 s to 14 to 18 s, together with one more change: each board's social image is now a copy of its hero card's cached image.

The gate changed the most. It starts with the other jobs and polls the GitHub API for their results, so it holds a runner from the start and never queues at the end. When a required job fails, the gate fails seconds later. On one red run, verify failed at 13:36:53 and the gate went red at 13:37:00.

Once this round landed, a push to main took 92 s from start to gate.

## A faster type checker

The typecheck ran `tsc -b` on TypeScript 6 in about 15 s. We timed three compilers on the same 4-core runner:

| Compiler | Time | Peak memory |
|---|---:|---:|
| TypeScript 6.0.3 | 15.3 s | 800 MB |
| TypeScript 7.0.2 | 2.2 s | 680 MB |
| tsrs 7.1.0 beta | 0.6 s | 240 MB |

All three found the same 4 planted errors. CI now type-checks with tsrs, a Rust port of the TypeScript 7 compiler ([#555](https://github.com/YashM20/dot-matrix/pull/555)). It's a beta, so it runs with a guard: a small fixture with one planted error that crosses an import. If tsrs doesn't report exactly that error, the job fails. We pushed a real type error on purpose to test it, and the job went red 0.6 s after tsrs started.

The static checks step went from 37 s to 19 s on main. Production builds on Vercel still type-check with stable TypeScript 7, in about 2 s. The beta only gates CI.

## Skipping work that already passed

The next round, tracked in [#558](https://github.com/YashM20/dot-matrix/issues/558), stops running checks whose inputs already passed.

**Main pushes.** After a merge, main used to run CI and the probes again on the same code, about 92 s and 323 s. Now a light first job reads the commit's git tree and looks for a record that a PR run passed on that exact tree. When it finds one, every heavy job skips and the gate reports success ([#572](https://github.com/YashM20/dot-matrix/pull/572)). The first merge after that change ran CI in 17 s and the probes in 13 s. Since then, skipped main pushes have taken 15 to 25 s for CI and 9 to 19 s for the probes. Two CI runs took longer: one at 47 s when the tree lookup itself took 29 s, and one at 65 s when the gate waited 41 s for a runner.

The probes record a pass only when the PR ran every probe. A normal PR runs just the probes its changes reach, so main still runs them all after it. If another PR merged in between, the tree differs and everything runs. A full run with no skipping every night, at 03:15 UTC for CI and 03:30 UTC for the probes, backs it up. The cost is on the PR side: jobs there start about 9 s later, because the tree check runs first.

**Verify groups.** On a PR, each verify part now skips the groups that no changed file can reach ([#586](https://github.com/YashM20/dot-matrix/pull/586)). A scanner follows each group's imports as plain text, all the way down. A group whose imports it can't follow always runs, and a change to the lockfile, `package.json`, a tsconfig, `ci.yml` or the scanner itself runs every group. A PR run that skipped any group records no tree pass, so main runs CI in full for that tree.

It pays less than we hoped on card PRs. When it landed, 55 of the 105 groups imported the board manifest, which loads every board, so a one-card PR still ran about 60 groups. More of them reach it now: 74 of the 108, and a one-card PR runs 60 to 78 groups.

**A skip that should have run.** The probes workflow had a path filter that left out `package.json` and the lockfile. A Vite 8.4 bump in #556 broke the chunks probe, and nothing caught it until a probe run was started by hand. Dependency changes now start the probes ([#571](https://github.com/YashM20/dot-matrix/pull/571)). This is the failure #558 was written to guard against, and the reason every skip here falls back to running.

## What didn't work

**Skipping CI on bot commits.** The goldens bot pushes commits whose runs sit waiting for approval. Adding `[skip ci]` to them removed those runs, but GitHub then reported no required checks for the PR, so it could never merge. We tested it live and reverted it.

**Three Chromes per runner.** Two full runs passed with three probes on each 4-core runner. The third had two flakes. A theme sheet lost its focus on close while two other probes shared the runner, which was CPU contention. The life probe's touch slice failed even on a shard that ran one probe at a time: we had split it out ahead of the desktop slice, so it ran on a cold Chrome. Two probes per runner, with touch back after desktop, gave 249 of 249 passes over three full runs, at nearly the same wall time.

**Four verify workers on four cores.** The timing checks started to measure the contention. The pond-koi frame went from 1.16 to 4.95 ms while the load factor, which is meant to correct for a slow runner, still read 1.00. CI stayed green only because those checks warn. Now the groups with a timing check (38 then, 42 today) run last, alone. They took about 125 s one after another, which is why verify needed a third part.

**A cache key that never saved.** We renamed the cached card images so a renamed card draws a new one, and left the cache key as it was. The cache restored, missed all 273 images and never saved, so every build drew them again in about 40 s. With the right files in the key, the next run drew none in 0.1 s.

**A typecheck cache.** Warm and cold typechecks took the same time, because the configs use `noEmit` without `incremental`. Caching the build info did nothing. The same digging found 251 files under `scripts/` that no tsconfig included, so nothing had ever type-checked them. They are in the typecheck now. It found 43 errors in them, and those are fixed (#553).

**Rust tools everywhere.** Most of that swap had already happened. Vite 8 builds with Rolldown, oxlint checks 1,069 files in 0.4 s, and Tailwind 4 runs on Rust. The slow parts are our own engine running in Node and in Chrome, and a tool swap doesn't touch them. The typecheck was the one place a native tool paid off.

## The numbers

| Check | Before | After |
|---|---|---|
| CI, push to gate | 212 s (312 s with the frame budget) | 92 s |
| verify | 159 s in one job | 58 to 76 s per part, three parts |
| typecheck | about 15 s | 0.6 s |
| Probes, full run on a PR | 980 s | 226 to 272 s |
| Probes, one-card PR | 440 s | 130 to 157 s |
| Lighthouse, 23 routes | 429 to 447 s | 167 to 199 s |
| SEO audit | 772 s | 181 s |
| Main push after a merge, CI | 92 s | 15 to 25 s |
| Main push after a full-probe PR, probes | 323 s | 9 to 19 s |

Since then a card state check (#565) joined CI, and a full CI run on main takes about 120 s. A full probe run on main takes about 280 s.

## What's left

Runner slots are the limit now. The free plan runs 20 jobs at once across the account, and a PR push with every probe on now wants 31: 11 jobs for CI and 20 for the probes. When several PRs push at once, they wait for each other. On 8 December five PRs pushed within one minute. Their CI runs took 113 to 630 s and their probe runs 795 to 966 s. In the slowest CI run, the build job waited about 8 minutes for a runner and then finished in 87 s.

One more step from #558 has landed. CI's build job and the probes now cache the built site, keyed by a hash of every tracked file except a short deny list of paths that can't reach the build ([#601](https://github.com/YashM20/dot-matrix/pull/601)). A later push that changes only denied paths, like docs or changelog lines, restores the built site when that key already has a copy and skips the build. Any other change, or a key with no copy yet, builds. In the probes that build takes 14 to 24 s. CI and the probes keep separate copies, because their builds differ.

Two steps are left. A PR job would skip when its inputs match a run that already passed on main (#559). CI's jobs would restore a cached `node_modules`, as the probe shards already do, and skip `pnpm install`, which #563 puts at about 5 to 8 s a job. The targets are a docs-only PR in 20 to 25 s and a one-card PR in 45 to 60 s.

No single job stands out now. In the last two full CI runs on main, no job took more than 88 s. On verify, the next lever is still the board manifest: splitting it out of the groups that import it would let a card PR skip most of them.

The runs behind each number in this post are linked in the evidence log, [#554](https://github.com/YashM20/dot-matrix/issues/554).
