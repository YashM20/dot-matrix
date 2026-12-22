visitor: none
engineering: The sampler's first run (#794): every DotBuffer has one object shape from birth, the composite and band loops make no call per cell for in-range values, and a lattice pass works out its geometry once instead of per row band; pixels unchanged, guarded by `scripts/verify/sampler-cold.ts`.
