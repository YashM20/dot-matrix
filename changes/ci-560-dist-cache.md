visitor: none
engineering: CI's build job and the probes build restore dist/ from a cache keyed by every tracked file outside a checked DENY list plus the build env and Node, and skip the build on a hit; the nightly run rebuilds and compares. registry.json was stale on main (the build regenerated it before its own check); it is regenerated, and the static job now checks it as committed (#560).
