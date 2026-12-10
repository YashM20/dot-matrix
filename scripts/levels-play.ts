/**
 * Checks for the LEVELS one-button games (#653): STACK (src/game/mini/stack.ts) and LANDER (src/game/mini/lander.ts),
 * on their cards (src/widgets/boards/levels-stack.ts, levels-lander.ts):
 * - determinism: the autopilot's run from a seed replays to the same state, and a different seed plays another game;
 * - the rules from scripted inputs: a true drop keeps the width and pays the perfect bonus, a drop a block off cuts that
 *   block and it falls, a drop clear of the row below ends the game, four perfect drops win a block back; a lander that
 *   never burns crashes, a burn costs one step of fuel and slows the fall, the autopilot lands and is paid;
 * - the cards: the attract loop is a pure function of t, a key press starts a game once, a pure draw mid-game changes
 *   nothing, one red layer at most, the control box under the label, and a frame (layers + sample) in budget (warn-only).
 * Called from verify (group `levels-play`); also runnable alone: `npx tsx scripts/levels-play.ts`.
 */
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import { FUEL, SAFE, lander } from '../src/game/mini/lander'
import { STACK_START, STACK_W, stack, stackAt, topRow, type Stack } from '../src/game/mini/stack'
import { autoplay, replay, stateHash, type MiniGame, type MiniState } from '../src/game/mini/types'
import { landerSession, lvLander } from '../src/widgets/boards/levels-lander'
import { lvStack, stackSession } from '../src/widgets/boards/levels-stack'
import { withChrome, type WidgetContext, type WidgetPreset } from '../src/widgets/types'
import type { Assert } from './lib/check'
import { fmtLoaded, medianLoaded } from './lib/load'

/** Step `s` with no input until `ok(s)` (at most `max` steps); true when it got there. */
function until<S extends MiniState>(g: MiniGame<S>, s: S, ok: (s: S) => boolean, max = 6000) {
  for (let i = 0; i < max && !ok(s); i++) g.step(s, 0)
  return ok(s)
}
/** Slide the row to column `c` and drop it there. */
function dropAt(s: Stack, c: number) {
  until(stack, s, x => stackAt(x) === c)
  stack.step(s, 1)
}

export function levelsPlayChecks(assert: Assert) {
  // ── determinism ──
  for (const g of [stack, lander] as unknown as MiniGame<MiniState>[]) {
    const a = autoplay(g, 7, 60 * 40), b = replay(g, 7, a.inputs), c = autoplay(g, 8, 60 * 40)
    assert(`levels-play: ${g.id} replays its autopilot run to the same state`, stateHash(a.state) === stateHash(b))
    assert(`levels-play: ${g.id} plays another game from another seed`, stateHash(a.state) !== stateHash(c.state))
    assert(`levels-play: ${g.id} autopilot survives 40 s and scores`, !a.state.over && a.state.score > 0, `score ${a.state.score}`)
  }

  // ── STACK rules ──
  {
    const s = stack.create(3), [q] = topRow(s)
    dropAt(s, q)
    assert('levels-play: a true drop keeps the width and pays the perfect bonus', s.w === STACK_START && s.height === 2 && s.perfect && s.score === 20, `w ${s.w} score ${s.score}`)
    const before = s.score, [q1] = topRow(s)
    dropAt(s, q1 + 1)
    assert('levels-play: a drop a block off loses that block, which falls', s.w === STACK_START - 1 && s.cuts.some(c => c.w === 1 && c.x0 === q1 + STACK_START) && s.score === before + 10)
    const [q2, w2] = topRow(s), off = q2 >= s.w ? 0 : STACK_W - s.w
    dropAt(s, off)
    assert('levels-play: a drop clear of the row below ends the game', s.over && (off + s.w <= q2 || off >= q2 + w2), `row ${q2}+${w2}, drop at ${off}`)
    // one block lost, then perfect drops: the fourth in a row wins it back
    const u = stack.create(5)
    dropAt(u, topRow(u)[0] + 1)
    for (let i = 0; i < 4; i++) dropAt(u, topRow(u)[0])
    assert('levels-play: four perfect drops in a row win back a lost block', u.w === STACK_START && u.streak === 4, `w ${u.w} streak ${u.streak}`)
  }

  // ── LANDER rules ──
  {
    const s = lander.create(2)
    until(lander, s, x => x.over || x.landed)
    assert('levels-play: a lander that never burns crashes', s.over && s.hit >= SAFE, `hit ${s.hit.toFixed(1)}`)
    const b = lander.create(2)
    lander.step(b, 0)
    const v0 = b.vy
    lander.step(b, 1)
    for (let i = 0; i < 12; i++) lander.step(b, 0)
    assert('levels-play: a burn costs one step of fuel and slows the fall', b.fuel === FUEL - 1 && b.vy < v0, `${v0.toFixed(1)} → ${b.vy.toFixed(1)}`)
    const a = lander.create(2)
    for (let i = 0; i < 6000 && !a.landed && !a.over; i++) lander.step(a, lander.bot(a))
    assert('levels-play: the autopilot lands softly and is paid for it', a.landed && a.hit < SAFE && a.score === a.paid && a.paid > 50, `hit ${a.hit.toFixed(1)} paid ${a.paid}`)
  }

  // ── the cards ──
  const pairs: [WidgetPreset, { reset(): void; frame(ctx: WidgetContext): { mode: string; s: MiniState } }][] = [[lvStack, stackSession], [lvLander, landerSession]]
  for (const [p, session] of pairs) {
    const key = Object.keys(p.defaults ?? {})[0]
    const ctx = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: p.grid, data: { [key]: 0 }, ...extra })
    const dots = (c: WidgetContext) => sampleLayers(withChrome(p)(c), p.grid, p.style, dot480).map(d => `${d.x},${d.y},${d.r.toFixed(2)},${d.color}`).join(';')
    session.reset()
    const a = dots(ctx(6.3)), b = dots(ctx(1)), c = dots(ctx(6.3))
    assert(`levels-play: ${p.id} attract loop is a pure function of t`, a === c && a !== b)
    session.reset()
    session.frame(ctx(5))
    // views share the live state: read each one before the next frame
    const k = session.frame(ctx(5.03, { data: { [key]: 1 } })), started = k.mode === 'play' && k.s.frame === 0
    const held = session.frame(ctx(5.3, { data: { [key]: 1 } }))
    assert(`levels-play: ${p.id} a key press starts a game once`, started && held.mode === 'play' && held.s.frame > 0)
    const mid = session.frame(ctx(5.6)), at = stateHash(mid.s)
    withChrome(p)({ t: 2, data: { [key]: 1 }, pure: true })
    withChrome(p)({ t: 0, data: { [key]: 1 }, reducedMotion: true, pure: true })
    assert(`levels-play: ${p.id} a pure draw mid-game changes nothing`, stateHash(session.frame({ ...ctx(5.6), pure: true }).s) === at)
    session.reset()
    let worst = 0
    for (const t of [0, .7, 1.3, 2.9, 4.4, 6.1, 8.3, 11.2, 15.5, 21]) worst = Math.max(worst, withChrome(p)({ t, data: { ...p.defaults } }).filter(l => l.tone === 'active').length)
    assert(`levels-play: ${p.id} draws at most one red layer`, worst <= 1, `${worst}`)
    const inside = (p.controls ?? []).every(c => c.box[0] >= 0 && c.box[1] >= 10 && c.box[0] + c.box[2] <= p.grid.cols && c.box[1] + c.box[3] <= p.grid.rows)
    assert(`levels-play: ${p.id} control box sits inside the grid, under the label`, inside)
    const r = medianLoaded(i => sampleLayers(withChrome(p)({ t: 1.5 + i * .37, grid: p.grid, data: { ...p.defaults } }), p.grid, p.style, dot480).length, 9)
    assert(`levels-play: ${p.id} frame ≤ 4 ms (layers + sample, median warm × load)`, r.ms <= 4 * r.load, fmtLoaded(r))
    session.reset()
  }
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('levels-play')
  levelsPlayChecks(assert)
  done()
}
