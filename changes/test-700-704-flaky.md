visitor: none
engineering: Run scripts/verify/history.ts on a fake clock so timers and scroll holds never race under load, and wait for menuWiring to populate useMenuButton's cache in menu-flash instead of sleeping 600 ms after the chunk fetch (#704, #700).
