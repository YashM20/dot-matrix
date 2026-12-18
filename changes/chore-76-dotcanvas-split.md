visitor: none
engineering: DotCanvas.tsx is split by concern into its view hooks, the renderer choice, the transients, the canvas draws, the static frames and the live frames, each a module of its own next to it, with no change to what it draws or when (#76, #838).
