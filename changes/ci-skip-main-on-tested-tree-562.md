visitor: none
engineering: CI and probes record the tested PR merge tree (`ci-pass-<tree>` and full-suite `probes-pass-<tree>`) and skip redundant main-push runs on matching two-parent merges, backed by nightly full runs with no result-cache skip on main (#562, #572).
