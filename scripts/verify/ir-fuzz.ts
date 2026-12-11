/**
 * Random Field IR programs for the row evaluator's parity check (engine-perf.ts): seeded ASTs over every core builtin,
 * the noise pack, `let`, ternaries, `^` (small integer and real exponents) and `for` folds, compiled raw (no clamp to
 * hide a difference). Each program's register evaluator (`evalOne` and `evalRow` on a sub-range) must match the
 * `new Function` backend bit for bit (`Object.is`, so NaN and -0 count).
 */
import '../../src/engine/noise/ir'
import { IR_FUNCTIONS, validate, type BinOp, type FnName, type Node } from '../../src/engine/ir/ast'
import { compileJS } from '../../src/engine/ir/compile'
import { mulberry32 } from '../../src/engine/sampler/jitter'

const OPS: BinOp[] = ['+', '-', '*', '/', '%', '^', '<', '<=', '>', '>=', '==', '!=']
// no -0 literal: a source can't write one (`-0` parses to a negation, generated below) and JSON can't carry one
const NUMS = [0, .5, 1, 2, 3, -1.25, 7.5, .001]
const INS = ['u', 'v', 't', 'pointer.x', 'pointer.y', 'pointer.down'] as const

function program(rand: () => number): Node {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)]
  const fns = Object.keys(IR_FUNCTIONS) as FnName[]
  let names = 0
  const gen = (depth: number, scope: string[], inLoop: boolean): Node => {
    const r = rand()
    if (depth <= 0 || r < .18) {
      const k = rand()
      if (k < .3) return { k: 'num', v: rand() < .5 ? pick(NUMS) : Math.round((rand() * 8 - 4) * 100) / 100 }
      if (k < .45 && scope.length) return { k: 'ref', name: pick(scope) }
      if (k < .5) return { k: 'data', key: 'a' }
      // u twice as often: it is the vector input
      return { k: 'in', name: rand() < .4 ? 'u' : pick(INS) }
    }
    const d = depth - 1
    if (r < .26) return { k: 'neg', a: gen(d, scope, inLoop) }
    if (r < .5) {
      const op = pick(OPS)
      // `^` with a literal small integer takes the unrolled path, anything else Math.pow
      const b = op === '^' && rand() < .6 ? { k: 'num' as const, v: Math.floor(rand() * 5) } : gen(d, scope, inLoop)
      return { k: 'bin', op, a: gen(d, scope, inLoop), b }
    }
    if (r < .58) return { k: 'cond', c: gen(d, scope, inLoop), a: gen(d, scope, inLoop), b: gen(d, scope, inLoop) }
    if (r < .82) {
      const fn = pick(fns), n = IR_FUNCTIONS[fn as keyof typeof IR_FUNCTIONS] as number
      return { k: 'call', fn, args: Array.from({ length: n }, () => gen(d, scope, inLoop)) }
    }
    if (r < .93 || inLoop) {
      const name = `x${names++}`
      return { k: 'let', name, value: gen(d, scope, inLoop), body: gen(d, [...scope, name], inLoop) }
    }
    const i = `i${names++}`, acc = `s${names++}`, from = Math.floor(rand() * 3)
    return { k: 'for', i, from, to: from + 1 + Math.floor(rand() * 4), acc, init: gen(d, scope, true), body: gen(d, [...scope, i, acc], true) }
  }
  return gen(5, [], false)
}

/** `count` seeded programs; returns the mismatches as `seed:program@(u, v)` strings, and how many compiled. */
export function fuzzIR(count: number, seed = 0x5eed): { bad: string[]; ran: number } {
  const rand = mulberry32(seed), bad: string[] = [], cols = 23, us = Float64Array.from({ length: cols }, (_, c) => c / (cols - 1))
  const out = new Float64Array(cols)
  const env = { t: 1.7, data: { a: .37 }, pointer: { x: .3, y: .6, down: true } }
  let ran = 0
  for (let p = 0; p < count && bad.length < 5; p++) {
    const ast = program(rand)
    try { validate(ast) } catch { continue } // over a limit (cost, work): not a program
    const fnP = compileJS(ast, { mode: 'function', raw: true }), clP = compileJS(ast, { raw: true })
    if (fnP.mode !== 'function') continue
    ran++
    const fFn = fnP(env), fCl = clP(env)
    for (const v of [0, .25, 2 / 7, 1]) {
      // a sub-range, so the row evaluator's column offset is exercised too
      const c0 = p % 3, c1 = cols - 1 - (p % 2)
      fCl.evalRow!(us, c0, c1, v, out)
      for (let c = c0; c <= c1; c++) {
        const want = fFn(us[c], v)
        if (!Object.is(out[c - c0], want) || !Object.is(fCl(us[c], v), want)) { bad.push(`#${p} @(${us[c]}, ${v}) row=${out[c - c0]} one=${fCl(us[c], v)} want=${want} ${JSON.stringify(ast).slice(0, 160)}`); break }
      }
    }
  }
  return { bad, ran }
}
