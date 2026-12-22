/**
 * What the DESK board builds when its chunk loads (#794). The printer draws on the main thread, so /desk/ loads the
 * whole board's code there. The calculator, the label maker and the typewriter draw in the sampling worker until a
 * visitor presses a key, yet each built its key caps, outlines and rasters at import: a third of the desk chunk's
 * evaluation on the main thread, for layers it never drew. They now build them on their first frame (`once`,
 * src/widgets/boards/desk-kit.ts). Checks:
 *  - no top-level statement of the three modules builds a layer, samples a shape or allocates a raster;
 *  - each tool's first frame builds its fixed layers once: a second frame, live or pure, draws the same layer objects.
 * On its own: `pnpm exec tsx scripts/verify/desk-import.ts`.
 */
import { readFileSync } from 'node:fs'
import ts from 'typescript6'
import { checker, type Assert } from '../lib/check'
import { atPinnedClock } from '../lib/freeze'

const TOOLS = ['desk-calc', 'desk-label', 'desk-typewriter'] as const
/** Calls that build layers, sample a shape's sites or allocate a raster. A shape sampled at once is a call of a call: `rr(...)(0, 2.2)`. */
const BUILDS = /^(layer|T\.(dots|text|big|line|path|ring)|makeTapeBuf|barDots|gripLayer|new Cells)$/

/** Calls made at module top level, not inside a function, arrow, method or class body. */
function topLevelBuilds(file: string): string[] {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const out: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sf)
      if (BUILDS.test(callee) || ts.isCallExpression(node.expression)) out.push(`${callee.slice(0, 40)} (line ${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1})`)
    } else if (ts.isNewExpression(node) && BUILDS.test(`new ${node.expression.getText(sf)}`)) out.push(`new ${node.expression.getText(sf)} (line ${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1})`)
    ts.forEachChild(node, visit)
  }
  for (const stmt of sf.statements) if (!ts.isImportDeclaration(stmt) && !ts.isTypeAliasDeclaration(stmt) && !ts.isInterfaceDeclaration(stmt)) visit(stmt)
  return out
}

export async function deskImportChecks(assert: Assert) {
  for (const tool of TOOLS) {
    const found = topLevelBuilds(`src/widgets/boards/${tool}.ts`)
    assert(`desk import: ${tool} builds no layer, shape or raster at import, only on its first frame (#794)`, found.length === 0, found.join(', '))
  }

  const { deskBoard } = await import('../../src/widgets/boards/desk')
  for (const card of deskBoard.slice(1)) {
    const ctx = (t: number) => ({ t, grid: card.grid, data: { ...card.defaults } })
    const [a, b, c] = atPinnedClock(() => [card.layers(ctx(.5)), card.layers(ctx(7.25)), card.layers({ ...ctx(3), pure: true })])
    // the fixed parts: layers whose field is the same object in both frames (the rasters and the moving parts are rebuilt)
    const fixed = a.filter(l => b.some(m => m.field === l.field))
    const pure = fixed.filter(l => c.some(m => m.field === l.field))
    assert(`desk import: ${card.id}'s fixed layers are built once and kept, live and pure (#794)`, fixed.length >= 3 && pure.length >= 3, `${fixed.length} kept live, ${pure.length} in a pure draw, of ${a.length}`)
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/desk-import.ts')) {
  const { assert, done } = checker('desk-import')
  await deskImportChecks(assert)
  done('desk-import: all checks passed')
}
