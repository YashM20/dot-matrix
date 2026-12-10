/**
 * #31 checks: a document link opened as a new document (one undo step, the replaced canvas kept to BRING BACK,
 * a copy that would not open again never promised), and LINK LINEAGE as a graph (the link's family, cycle-safe
 * layout, every node named in text with its parent). `pnpm verify` runs them through `editorLinkChecks()` (group
 * `editor-links`); `scripts/editor.ts` runs them too. Alone: `node_modules/.bin/tsx scripts/editor/links.ts`.
 */
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import { historyOf } from '../../src/components/studio/doc'
import { addFrame, MAX_FRAMES, seedDoc, type EditorDoc } from '../../src/components/editor/doc'
import { BEFORE_KEY, canBringBack, decodeLink, encodeLink, familyText, linkDoc, linkFamily, linkGraph, linkPayload, stashCanvas, type LinkRecord } from '../../src/components/editor/link'
import { selFrames } from '../../src/components/editor/select'
import { useEditor } from '../../src/components/editor/store'
import { layoutGraph } from '../../src/components/dwitter/gallery'
import { DOTS_STYLE } from '../../src/components/dwitter/program'

type Assert = (name: string, cond: boolean, detail?: string) => void
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export async function editorLinkChecks(assert: Assert) {
  const seed = seedDoc(), pd = linkPayload(seed), pf = linkPayload(seed, [seed.frames[0].id])
  if (typeof pd === 'string' || typeof pf === 'string') { assert('#31 link: payloads', false, String(pd)); return }
  const [bd, bf] = await Promise.all([decodeLink(await encodeLink(pd)), decodeLink(await encodeLink(pf))])

  // ── a document link as a new document: one undo step, the old canvas kept (after a reload too) to bring back
  const mem = new Map<string, string>(), g0 = globalThis as { localStorage?: unknown }, fullKV = { getItem: () => null, setItem: () => { throw new Error('full') }, removeItem: () => {} }
  const memKV = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, x: string) => { mem.set(k, x) }, removeItem: (k: string) => { mem.delete(k) } }
  g0.localStorage = memKV
  const asNew = linkDoc(bd, (i => () => `q${i++}`)(0))
  assert('#31 link: a document link as a document of its own keeps its name and frame places, with new ids and source link:<id>; a full storage says so', asNew.name === bd.name && asNew.frames.length === 3 && asNew.frames.every((f, i) => f.id === `q${i}` && f.source === `link:${bd.id}` && f.x === bd.frames[i].x && f.y === bd.frames[i].y) && !stashCanvas(seed, bd.id, fullKV))
  // ASSETS can grow a canvas past MAX_FRAMES: a copy that would not open again is not kept, and the slot keeps what it held
  let big: EditorDoc = seed
  while (big.frames.length <= MAX_FRAMES) big = addFrame(big, seed.frames[0].card).doc
  const kvBig = new Map<string, string>([[`${BEFORE_KEY}.id`, 'older']]), bigKV = { getItem: (k: string) => kvBig.get(k) ?? null, setItem: (k: string, x: string) => { kvBig.set(k, x) }, removeItem: (k: string) => { kvBig.delete(k) } }
  assert('#31 link: a canvas that would not open again (past the frame limit) is not kept, so the note promises only undo', !stashCanvas(big, bd.id, bigKV) && kvBig.get(`${BEFORE_KEY}.id`) === 'older' && !kvBig.has(BEFORE_KEY), `${big.frames.length} frames`)

  useEditor.setState({ h: historyOf(seed), sel: {} })
  const st = useEditor.getState
  const offers = [st().stageLink(bd).replace, st().stageLink(bf).replace], before = st().h.present, nb = st().h.past.length
  const rids = st().replaceWithLink(bd), replaced = st().h.present
  assert('#31 store: OPEN AS NEW DOCUMENT is offered for a document link only; it replaces the canvas in one undo step, selects the frames, keeps the old canvas; undo brings it back', !!offers[0] && !offers[1] && same(replaced.frames.map(f => f.id), rids) && replaced.frames.every(f => f.source === `link:${bd.id}`) && st().h.past.length === nb + 1 && same(selFrames(st().sel), rids) && canBringBack(replaced) && st().stageLink(bd).already && (st().undo(), st().h.present === before) && !canBringBack(before))
  st().redo()
  const back = st().restoreCanvas(), now = st().h.present
  assert('#31 store: BRING BACK MY CANVAS restores the kept canvas in one undo step; the copy stays until the next replacement (a reload before the autosave loses nothing); a corrupt copy is refused', back && same(now.frames.map(f => f.id), before.frames.map(f => f.id)) && mem.has(BEFORE_KEY) && !canBringBack(now) && (st().undo(), st().h.present === replaced) && canBringBack(replaced) && (mem.set(BEFORE_KEY, '{bad'), !st().restoreCanvas()))
  delete g0.localStorage
  useEditor.setState({ h: historyOf(seed), sel: {} })

  // ── LINK LINEAGE: the family, drawn like the remix graph, every node in text with its parent
  const R = (id: string, parent?: string, kind: 'frame' | 'doc' = 'frame', frames = 1): LinkRecord => ({ id, ...(parent && { parent }), name: id, kind, frames, at: 1 })
  const fam = [R('a0000001', 'deadbeef'), R('a0000002', 'a0000001', 'doc', 3), R('a0000003', 'a0000002'), R('a0000004', 'a0000001'), R('b0000001')]
  const lg = linkGraph('a0000003', fam), row = (id: string) => lg.graph.nodes.find(n => n.entry.id === id)?.row
  const litN = sampleLayers(lg.layers, lg.graph.grid, { ...DOTS_STYLE, sizeMin: .15, sizeMax: .62 }, dot480).filter(d => d.r > 0).length
  assert('#31 lineage graph: a link\'s family (an unseen root, every descendant, no strangers) by depth like the remix graph, thumbnails and edges drawn, the frame\'s link framed', lg.graph.nodes.length === 5 && row('deadbeef') === 0 && row('a0000001') === 1 && row('a0000002') === 2 && row('a0000004') === 2 && row('a0000003') === 3 && row('b0000001') === undefined && lg.layers.length === 3 && litN > 200 && same(linkFamily('b0000001', fam).map(n => n.id), ['b0000001']), `${litN} dots`)
  const text = familyText(lg.graph.nodes.map(n => n.entry))
  assert('#31 lineage text: every node in the graph is listed with its parent (a sibling off the chain too)', text.length === 5 && text.some(t => t.id === 'a0000004' && /#a0000004 · a0000004 · frame · remix of #a0000001/.test(t.text)) && text.some(t => t.id === 'a0000002' && /3 frames · remix of #a0000001/.test(t.text)) && text.some(t => t.id === 'deadbeef' && /not seen in this browser · the oldest known/.test(t.text)), text.map(t => t.text).join(' | '))
  // a cycle of parents (A's parent B, B's parent A) is valid on the wire: the layout drops the back edge, keeps the others
  const cyc = [R('c0000001', 'c0000002'), R('c0000002', 'c0000001'), R('c0000003', 'c0000001')]
  const cg = linkGraph('c0000001', cyc), loop = layoutGraph(cyc)
  const edges = cg.graph.nodes.filter(n => n.parent).map(n => `${n.parent!.entry.id}>${n.entry.id}`).sort()
  assert('#31 lineage graph: a cycle of link parents lays out (finite size, one row per depth) with its back edge dropped and the ordinary edges kept', [cg.graph.grid.cols, cg.graph.grid.rows, loop.grid.cols, loop.grid.rows].every(Number.isFinite) && cg.graph.slotRows === 3 && same(edges, ['c0000001>c0000003', 'c0000002>c0000001']), `${cg.graph.grid.cols}×${cg.graph.grid.rows}; ${edges.join(', ')}`)
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.replace(/\\/g, '/').endsWith('editor/links.ts')) {
  let failed = 0
  await editorLinkChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor link check(s) failed`); process.exit(1) }
  console.log('\nAll editor link checks passed')
  process.exit(0)
}
