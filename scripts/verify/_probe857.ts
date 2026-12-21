import { checker } from '../lib/check'
const { assert } = checker('probe')
;(await import('./glyphs')).glyphChecks(assert)
const h = await import('../../src/widgets/boards/levels-hud')
console.log('mode', h.lockMode(), JSON.stringify(h.lockState()))
if (process.argv.includes('--reset')) h.resetLock()
;(await import('./game-worker')).gameWorkerChecks(assert)
