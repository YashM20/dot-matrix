visitor: none
engineering: The React Compiler now compiles DotCanvas, useCanvasDraw and the view hooks; its three effect hooks stay out of it for first-load bytes; the exit and the off-screen entrance skip set their state in render instead of an effect; and `scripts/verify/compiler.ts` fails if that split changes without a decision (#76, #844).
