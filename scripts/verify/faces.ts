/**
 * FACES refine fixes (#255) for `pnpm verify`: each pins one fix so it can't come back.
 * Bright features (eyes, brows, lips, shut lines) are one dot size per frame, CURIOUS rests with an open "o" mouth
 * that keeps its sides, and SLEEPY's Z's sit on whole card cells at one lattice. GRUMP and BOBBLE (#661) keep the
 * board's rules: the blush only while a face reacts, no reaction under reduced motion, a reaction that settles.
 */
import { facesBoard, faceCharacters, facePreset } from '../../src/widgets/boards/faces'
import { headFloor } from '../../src/widgets/boards/faces-kit'
import type { Layer } from '../../src/engine/types'
import type { WidgetPreset } from '../../src/widgets/types'
import { checker, type Assert } from '../lib/check'

type Sited = Layer & { sites?: [number, number][]; size?: number; lattice?: number; origin?: [number, number] }
const byId = (id: string) => facesBoard.find(p => p.id === id)!
const at = (p: WidgetPreset, t: number, hour: number, poke = 0, reducedMotion = false) =>
  p.layers({ t, data: { ...p.defaults, hour, poke }, reducedMotion }) as Sited[]
/** The same face with a memory of its own, never touched. */
const fresh = (id: string) => facePreset(Object.values(faceCharacters).find(c => c.id === id)!)
const red = (ls: Sited[]) => ls.filter(l => l.tone === 'active').reduce((n, l) => n + (l.sites?.length ?? 0), 0)
/** A frame's signature: every site layer's sites, and the label row (the caption) sampled cell by cell. */
const sig = (ls: Sited[]) => ls.map(l => {
  if (l.sites) return `${l.tone}:${l.sites.map(s => s.join(',')).join(';')}`
  const f = l.field as (u: number, v: number) => number, row: number[] = []
  for (let y = 0; y < 10; y++) for (let x = 0; x < 144; x++) row.push(+(f((x + .5) / 143, (y + .5) / 143) > .5))
  return `${l.tone}:${row.join('')}`
}).join('|')
/** The halftone's feature layer: `value` sites at the halftone size (the glints are a separate, smaller layer). */
const features = (ls: Sited[]) => ls.find(l => l.tone === 'value' && l.sites && l.size === 2.5)

export function facesChecks(assert: Assert) {
  // a stroke mixed full and half-size dots when the features shared the head's soft edges
  const mixed: string[] = []
  for (const id of ['face-calm', 'face-curious', 'face-sleepy', 'face-grump', 'face-bobble']) {
    const p = byId(id)
    // the tap lands at t = 1000, far past any smoke render's t, so this memory never leaks into another frame
    for (const [t, poke] of [[0, 0], [1.3, 0], [1000, 1], [1000.7, 1]] as const) {
      const f = features(at(p, t, 9.7, poke))
      if (!f) { mixed.push(`${id} t=${t}: no feature layer`); continue }
      const vals = new Set(f.sites!.map(([x, y]) => (f.field as (u: number, v: number) => number)(x / 143, y / 143).toFixed(3)))
      if (vals.size !== 1) mixed.push(`${id} t=${t}: ${[...vals].join(', ')}`)
    }
    at(p, 1001, 9.7, 0)
  }
  assert('faces: bright features are one dot size per frame', !mixed.length, mixed.join('; '))

  // CURIOUS rests with a small open mouth: a ring of lit sites with a dark middle, not two or three loose dots
  const cur = byId('face-curious'), mouth = features(at(cur, 0, 9.7))!.sites!.filter(([x, y]) => y > 100 && y < 118 && Math.abs(x - 73.5) < 9)
  const xs = mouth.map(s => s[0]), ys = mouth.map(s => s[1])
  const midLit = mouth.some(([x, y]) => Math.abs(x - (Math.min(...xs) + Math.max(...xs)) / 2) < 1.4 && Math.abs(y - (Math.min(...ys) + Math.max(...ys)) / 2) < 1.4)
  assert('faces: CURIOUS rests with an open "o" mouth (8+ lit sites, dark middle)', mouth.length >= 8 && !midLit, `${mouth.length} lit mouth sites, middle lit: ${midLit}`)

  // the Z's grew on a fractional lattice (1.7 to 2.9), so their diagonals stepped and mixed sizes
  const off: string[] = []
  const sleepy = byId('face-sleepy')
  for (const t of [0, .4, 1.1, 2.3, 3]) {
    const zs = at(sleepy, t, 23).filter(l => l.lattice !== undefined && l.tone === 'idle' && l.origin)
    if (zs.length !== 3) off.push(`t=${t}: ${zs.length} Z's`)
    for (const z of zs) if (z.lattice !== 2 || !z.origin!.every(Number.isInteger)) off.push(`t=${t}: lattice ${z.lattice} at ${z.origin}`)
  }
  assert('faces: SLEEPY Z\'s sit on whole card cells at a 2-cell lattice', !off.length, off.join('; '))

  // the new faces (#661): red only mid-reaction, the reaction settles back to the untouched face, none under reduced motion
  const rules: string[] = []
  for (const id of ['face-grump', 'face-bobble']) {
    const p = byId(id)
    if (red(at(p, 0, 9.7)) || red(at(p, 1.3, 9.7))) rules.push(`${id}: red at rest`)
    // tap at t = 2000 (far from other checks); 1.2 s in, the face blushes; 6 s on it is the same as a face never tapped
    at(p, 2000, 9.7, 1)
    if (!red(at(p, 2001.2, 9.7, 1))) rules.push(`${id}: no blush mid-reaction`)
    const settled = sig(at(p, 2006, 9.7, 0)), untouched = sig(at(fresh(id), 2006, 9.7, 0))
    if (settled !== untouched) rules.push(`${id}: still reacting 6 s after a tap`)
    const r = fresh(id)
    at(r, 3000, 9.7, 0, true); at(r, 3000.1, 9.7, 1, true)
    if (red(at(r, 3001.2, 9.7, 1, true))) rules.push(`${id}: reacts under reduced motion`)
  }
  assert('faces: GRUMP and BOBBLE blush only while reacting, settle by themselves, and keep still under reduced motion', !rules.length, rules.join('; '))

  // #729: a frame skips the sites the head's distance table puts off the head; a head shape that changes faster than a
  // cell per cell would make the table skip sites the head reaches, and dots would go missing from the rim
  const over: string[] = []
  for (const c of Object.values(faceCharacters)) {
    let worst = -Infinity, wx = 0, wy = 0
    for (let y = -95; y <= 95; y += .37) for (let x = -95; x <= 95; x += .37) {
      const e = headFloor(c.look.head, x, y) - c.look.head(x, y)
      if (e > worst) { worst = e; wx = x; wy = y }
    }
    if (worst > 0) over.push(`${c.id}: the table's floor is ${worst.toFixed(3)} over the head at (${wx.toFixed(1)}, ${wy.toFixed(1)})`)
  }
  assert('faces: the head distance table never skips a site the head reaches (#729)', !over.length, over.join('; '))
}

// standalone: pnpm exec tsx scripts/verify/faces.ts
if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/faces.ts')) {
  const { assert, done } = checker('faces')
  facesChecks(assert)
  done('faces: all checks passed')
}
