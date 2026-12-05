visitor: none
engineering: The root typecheck runs on tsrs instead of TypeScript 6 (about 0.6 s against 15 s), with a guard that fails if tsrs stops catching a planted error; TypeScript moves to 7.0.2, which the production build typechecks with, and the two scripts on the classic API keep TypeScript 6 under an alias (#544, #555).
