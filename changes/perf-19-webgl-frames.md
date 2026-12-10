visitor: In MAKE, the GPU cards you add as frames now draw at their full dot count, as they do on the GPU board.
engineering: Editor frames whose layers are GPU-tagged draw on WebGL2 by the board renderer rule, through the shared context, with a Canvas fallback when it is lost, refused or too slow (editor/glFrames.ts, scripts/editor/gl.ts, #19).
