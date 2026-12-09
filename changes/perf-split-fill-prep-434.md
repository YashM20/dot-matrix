visitor: none
engineering: The tile-split fill (still off) no longer builds maps, index arrays, path arrays or closures each frame: its scratch is reused, and a Node check holds its fills to a fresh-array reference in order. `canvas-split.ts --bench` reads its bytes and time a frame, and the squares probe now reports the split's pixel moves in the light theme beside the dark (#434).
