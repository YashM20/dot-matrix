visitor: none
engineering: The CI setup action restores node_modules from the cache probes and browsers already use and skips pnpm install on an exact hit; only main saves it, from its own commit, so the goldens run no longer saves a work branch's install into main's entry (#563).
