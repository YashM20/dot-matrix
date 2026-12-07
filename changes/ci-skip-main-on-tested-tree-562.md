visitor: none
engineering: CI and probes record the tested PR merge tree (`ci-pass-<tree>` and full-suite `probes-pass-<tree>`) and skip redundant main-push runs when the exact tree already passed on the PR, backed by nightly full uncached runs on main (#562).
