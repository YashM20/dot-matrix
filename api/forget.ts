/** `POST /api/forget` (#169): see `./_lib/routes.ts`. */
import { entry } from './_lib/deps.js'

export default entry('forget')

// Deliberate type error to show the tsrs typecheck failing in CI (#544). Reverted in the next commit.
import { keyId } from './_lib/cookie.js'
export const guardDemo: number = keyId('secret')
