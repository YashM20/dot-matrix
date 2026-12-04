visitor: none
engineering: CI runs each job's independent checks at once on the runner's 4 cores: verify spreads its groups over 4 workers, the static and site checks run side by side, the build compiles React in worker threads and copies board OG images, and setup fetches pnpm in one step (#544, PR TBD).
