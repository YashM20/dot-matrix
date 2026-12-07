visitor: none
engineering: CI cancels remaining jobs via cancel-on-fail when check + build fails, tightens job and step timeouts, adds an opt-in DOT_PROBE_DEADLINE_S deadline in scripts/lib/chrome.ts and cdp.ts, adds a 30-minute watchdog workflow, and removes fixed-sleep races in c10-pal (#564, #567).
