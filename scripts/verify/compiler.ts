/**
 * React Compiler coverage for DotCanvas (#76). Every card draws through DotCanvas and the hooks split out of it, and the
 * compiler skips a component without a word: the build logs nothing, and React Doctor only reports. This compiles each
 * file with the babel plugin and the options vite.config.ts gives it, and fails when:
 *  - a listed component or hook is skipped (`'use no memo'`) or bails out (a `CompileError`, e.g.
 *    preserve-manual-memoization, which kept DotCanvas uncompiled), or isn't compiled at all;
 *  - one of the three effect hooks left uncompiled for first-load bytes (#844: compiling them too put first load over the
 *    150 kB budget) is compiled, or skipped for any reason but its `'use no memo'`. Compiling one is a size decision:
 *    change OPTED_OUT with `scripts/site/size.ts --check` beside it;
 *  - a read DotCanvas makes on every render on purpose lands in a memo slot. `prepare()` reads more than its arguments
 *    (a warm cache, the clock, the date) and the GPU budget moves on its own, so a slot keyed on the props would freeze
 *    them: a card that never finishes warming, or a GPU found too slow that keeps drawing on the GPU.
 *
 *   tsx scripts/verify/compiler.ts
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parseSync, transformSync, traverse, types as t } from '@babel/core'
import type { Assert } from '../lib/check'

const require = createRequire(import.meta.url)
const PLUGIN = require.resolve('babel-plugin-react-compiler')

/** The files and the components and hooks in each that must compile (`''`: an arrow assigned to a const). */
const COMPILED: Record<string, string[]> = {
  'src/components/DotCanvas.tsx': ['DotCanvas', 'DotCanvasBody'],
  'src/components/InteractiveCanvas.tsx': ['InteractiveCanvas'],
  'src/components/useCanvasDraw.ts': ['useCanvasDraw'],
  'src/components/canvasHooks.ts': ['', 'useOnScreen', 'useBackingScale'],
}
/** DotCanvas's effect hooks, kept out of the compiler by `'use no memo'` for first-load bytes. */
const OPTED_OUT = ['src/components/useLiveFrames.ts', 'src/components/useStaticFrames.ts', 'src/components/useTransients.ts']
/** Calls in DotCanvas's compiled code that must run on every render, outside any `if ($[i] !== …)` memo block. */
const PER_RENDER = ['prepare(raw, reducedMotion, warmAt(motion, fps))', 'gl.webglReady()', 'gl.gpuSlow()']

type CompilerEvent = { kind: string; fnName?: string | null; reason?: string; detail?: { reason?: string; description?: string } }

/** Compile one file as the build does; returns the compiled code and the compiler's events. */
export function compile(file: string): { code: string; events: CompilerEvent[] } {
  const events: CompilerEvent[] = []
  const logger = { logEvent: (_f: string, e: CompilerEvent) => events.push(e) }
  const out = transformSync(readFileSync(file, 'utf8'), {
    filename: file, babelrc: false, configFile: false, sourceType: 'module',
    parserOpts: { plugins: ['typescript', 'jsx'] },
    plugins: [[PLUGIN, { logger }]],
  })
  return { code: out?.code ?? '', events }
}

const why = (e: CompilerEvent) => `${e.kind} ${e.fnName ?? '(anonymous)'}: ${e.detail?.reason ?? e.reason ?? ''} ${e.detail?.description ?? ''}`.trim()

/** The source of each call in `code` that sits inside a compiler memo block (an `if` whose test reads `$[i]`). */
export function memoized(code: string): string[] {
  const ast = parseSync(code, { babelrc: false, configFile: false, sourceType: 'module', parserOpts: { plugins: ['typescript', 'jsx'] } })
  const found: string[] = []
  const readsSlots = (n: t.Node) => code.slice(n.start ?? 0, n.end ?? 0).includes('$[')
  traverse(ast!, {
    CallExpression(path) {
      if (path.findParent(p => p.isIfStatement() && readsSlots(p.node.test))) found.push(code.slice(path.node.start ?? 0, path.node.end ?? 0))
    },
  })
  return found
}

export function compilerChecks(assert: Assert) {
  for (const [file, names] of Object.entries(COMPILED)) {
    const { code, events } = compile(file)
    const bad = events.filter(e => e.kind !== 'CompileSuccess')
    const ok = events.filter(e => e.kind === 'CompileSuccess').map(e => e.fnName ?? '')
    const missing = names.filter(n => !ok.includes(n))
    assert(`compiler: ${file} compiles with no skip or bail-out`, !bad.length && !missing.length,
      [...bad.map(why), ...missing.map(n => `${n || 'arrow'} not compiled`)].join('; ') || ok.map(n => n || 'arrow').join(', '))
    assert(`compiler: ${file} carries no 'use no memo'`, !/['"]use no memo['"]/.test(readFileSync(file, 'utf8')))
    if (file.endsWith('DotCanvas.tsx')) {
      const slots = memoized(code), frozen = PER_RENDER.filter(c => !code.includes(c) || slots.some(s => s.includes(c)))
      assert('compiler: DotCanvas asks prepare() and the GPU budget on every render, outside the memo slots', !frozen.length, frozen.join(', ') || PER_RENDER.join(', '))
    }
  }
  for (const file of OPTED_OUT) {
    const { events } = compile(file)
    const odd = events.filter(e => !(e.kind === 'CompileSkip' && /directive/.test(e.reason ?? e.detail?.reason ?? '')))
    assert(`compiler: ${file} stays out of the compiler by its 'use no memo' only`, events.length > 0 && !odd.length, odd.map(why).join('; ') || 'skipped by directive')
  }
  // the check reads a bail-out: a hand memo the compiler can't keep must show as an error here
  const probe = 'import { useCallback, useState } from "react"\nexport function Probe() {\n  const [a, setA] = useState(false), off = useCallback(() => setA(false), [])\n  return <button onClick={off}>{String(a)}</button>\n}\n'
  const events: CompilerEvent[] = []
  transformSync(probe, { filename: 'Probe.tsx', babelrc: false, configFile: false, parserOpts: { plugins: ['typescript', 'jsx'] }, plugins: [[PLUGIN, { logger: { logEvent: (_f: string, e: CompilerEvent) => events.push(e) } }]] })
  assert('compiler: the logger reports a bail-out (the shape that skipped DotCanvas)', events.some(e => e.kind === 'CompileError'), events.map(why).join('; '))
}

if (/verify[\\/]compiler\.ts$/.test(process.argv[1] ?? '')) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('compiler')
  compilerChecks(assert)
  done('compiler checks passed')
}
