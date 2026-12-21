visitor: Category pages and ALL respond sooner to taps while cards load and fade in.
engineering: Static grid cards take their entrance and settled frames from the sample worker with a per-card reveal buffer cache, static first draws defer out of React render (banding heavy draws into row slices), and entering animated cards skip main-thread layers() on frame 0 (#794).
