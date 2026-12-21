import { checker } from '../lib/check'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import { withChrome, type WidgetContext } from '../../src/widgets/types'
const { assert } = checker('probe')
if (!process.argv.includes('--fresh')) (await import('./glyphs')).glyphChecks(assert)
const { voiceCard } = await import('../../src/widgets/boards/motion-voice')
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: voiceCard.grid, ...extra, data: { ...voiceCard.defaults, ...extra.data } })
const sample = (ctx: WidgetContext) => sampleLayers(withChrome(voiceCard)(ctx), voiceCard.grid, voiceCard.style, dot480)
const sig = (d: any[]) => d.map(x => `${x.x.toFixed(2)},${x.y.toFixed(2)},${x.r.toFixed(2)},${x.color}`).join(';')
const a = sig(sample(ctxOf(5.1, { reducedMotion: true }))), b = sig(sample(ctxOf(2.6)))
console.log('still', a === b, a.length, b.length)
const restOnGrid = [0.2, 2.6, 5.5].map(t => voiceCard.layers(ctxOf(t)).every(l => !l.sites || l.sites.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y)) || l.size === 1.3))
console.log('grid', restOnGrid, 'frames', [.6, .9, 3.9, 4.1, 5.7, 5.9].map(t => voiceCard.layers(ctxOf(t)).length))
