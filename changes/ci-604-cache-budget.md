visitor: none
engineering: PR runs restore the pnpm store and OG image caches without saving them (the setup action now caches the store itself, main saves, and main saves OG images only when one changed), and a daily cache-prune workflow deletes the caches of closed PRs and deleted branches, so main's caches stop being evicted (#604).
