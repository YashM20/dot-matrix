visitor: Boards under the CRT and VFD displays stay smooth while their live cards run.
engineering: Display stages render from one shared frame loop that takes turns only once frames run long, and skip cards out of view; theme-speed gates a board at rest under a skin (no dropped frame, stages show the card frames they copy) and drops the known-slow exception for components under CRT (#583).
