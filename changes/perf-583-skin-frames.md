visitor: Boards under the CRT and VFD displays stay smooth while their live cards run.
engineering: Display stages render from one shared frame loop with an 8 ms frame budget and pause out of view, and theme-speed gates a board at rest under a skin to a 34 ms frame gap, with the known-slow exception for components under CRT dropped (#583).
