visitor: none
engineering: On a PR, `pnpm verify --base HEAD^1` skips the verify groups that none of the changed files can reach through their import graph, with a line per skip, and runs them all when a shared file changes or the scan cannot follow an import (#561).
