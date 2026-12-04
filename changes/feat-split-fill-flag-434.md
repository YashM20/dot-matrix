visitor: none
engineering: A `split` release flag (off by default) passes the split fill size to the canvas buffer renderer on the main thread and in the sample worker, so the owner can compare it on a GPU machine (#434, #521).
