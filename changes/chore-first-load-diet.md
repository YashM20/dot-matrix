visitor: none
engineering: The card input layer (useControlInput, ControlOverlay and the control math) left first load for its own chunk, which every board waits for and each card page preloads; first load is about 7 kB gz lighter, and the three effect hooks stay uncompiled because compiling them measured as noise for 1.9 kB (after #844, #852).
