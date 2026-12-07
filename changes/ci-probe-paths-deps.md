visitor: none
engineering: the probes workflow now starts on package.json and pnpm-lock.yaml changes, so dependency bumps run the browser probes on the PR and on main. A Vite 8.4 bump in #556 broke the chunks probe, and no probe ran until one was dispatched by hand.
