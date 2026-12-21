visitor: none
engineering: The card input layer (useControlInput, ControlOverlay and the control math) moved out of first load into its own chunk; every board waits for it beside its own chunk and each card page preloads it, so first load drops by about 7 kB gz with no card waiting longer (after #844).
