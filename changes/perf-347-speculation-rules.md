visitor: none
engineering: A Speculation-Rules header prefetches the blog, about and legal pages on hover in Chromium, prefetch only, with the API, registry, card pages and query links left out; scripts/site/speculation.ts checks it with its own path matcher, so it runs on Node 22 (no URLPattern) and agrees with URLPattern where Node has it (#347).
