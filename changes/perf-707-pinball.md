visitor: none
engineering: ARCADE's PINBALL draws its demo loop in the sampling worker while nobody plays and no best is stored, as the other ARCADE and LEVELS games do since #824; a game in play stays on the main thread, and scripts/verify/game-worker.ts checks the worker's frames (#707, #829).
