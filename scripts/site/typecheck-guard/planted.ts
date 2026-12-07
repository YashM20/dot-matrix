// Fixture for scripts/site/typecheck-guard.ts: the call below passes a string where lib.ts wants a number.
// The guard needs this exact error (TS2345, on this file) to come back from the root typechecker.
import { cells } from './lib.js'

export const total = cells('twelve')
