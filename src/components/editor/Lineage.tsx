/**
 * Remix lineage in CODE (E5). Programs: the old RemixGraph (deleted in round 2, restored from f9bafb2) — the
 * eight examples and the programs this browser shared or opened, drawn in dots: each node a thumbnail of
 * the program, dotted edges from a program to its remixes, the current one framed in the accent. A click
 * on a node opens it as a frame (or selects the frame it made); the list under the graph holds every node as a
 * button, the keyboard's way in (#208). Frames: the frame / document links the selected frame came from, as far
 * as this browser saw them, drawn the same way (#31): a frame link as one frame, a document link as its tiles, the
 * link the frame came from framed in the accent; the chain is listed under the graph as text.
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { irGuard } from '../../engine/ir/guard'
import { renderCanvas } from '../../engine/renderer/canvasRenderer'
import { sampleLayers } from '../../engine/sampler/gridSampler'
import { useThemeTokens } from '../../site/theme/useTheme'
import { clearGallery, graphLayers, layoutGraph, loadGallery, nodeAt, type Entry } from '../dwitter/gallery'
import { DOTS_STYLE, sandboxedThumbs, userRemote } from '../dwitter/program'
import { ProgramLikes } from '../likes/slot'
import type { EditorFrame } from './doc'
import { familyText, lineage, linkGraph, linkSource, loadLinks } from './link'
import { getEditor } from './store'
import { Section } from './ui'

const graphStyle = { ...DOTS_STYLE, sizeMin: .15, sizeMax: .62 }
/** The thumbnails' own time budget: a gallery program too slow for this device draws an empty slot. */
const thumbs = irGuard()
/** The same budget, with the programs sampled in the IR sandbox worker while it runs. */
const remoteThumbs = sandboxedThumbs(thumbs, userRemote)
/**
 * localStorage reads keyed by a stamp the caller bumps after a write. The stamp is an input on purpose: the React
 * Compiler memoizes by what a callback reads, so a dependency the callback never reads would never refresh it.
 */
const galleryAt = (_stamp: number) => loadGallery()
const linksAt = (_stamp: string) => loadLinks()

/** The remix graph; `current` is the selected program's hash, `version` bumps when the gallery changed. */
export function RemixGraph({ current, version = 0 }: { current?: string; version?: number }) {
  const [cleared, setCleared] = useState(0)
  const list = useMemo(() => galleryAt(version + cleared), [version, cleared])
  const graph = useMemo(() => layoutGraph(list), [list])
  const theme = useThemeTokens(), ref = useRef<HTMLCanvasElement>(null), [landed, setLanded] = useState(0)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    let gone = false
    const h = setTimeout(() => {
      const ctx = c.getContext('2d'), g = graph.grid, k = Math.min(2, window.devicePixelRatio || 1)
      if (!ctx) return
      c.width = Math.round(g.cols * g.pitch! * k); c.height = Math.round(g.rows * g.pitch! * k)
      ctx.setTransform(k, 0, 0, k, 0, 0); ctx.fillStyle = theme.surface; ctx.fillRect(0, 0, c.width, c.height)
      userRemote.begin()
      renderCanvas(ctx, sampleLayers(graphLayers(graph, current, undefined, remoteThumbs), g, graphStyle, theme))
      thumbs.settle()
      // thumbnails whose values were still in the worker drew empty: draw again once they land
      const done = userRemote.flush(() => { if (!gone) setLanded(n => n + 1) })
      c.dataset.pending = done ? '' : '1'
      c.dataset.nodes = String(graph.nodes.length); c.dataset.cols = String(g.cols); c.dataset.rows = String(g.rows)
    }, landed ? 0 : 60)
    return () => { gone = true; clearTimeout(h) }
  }, [graph, current, theme, landed])
  const open = (e: Entry) => { getEditor().insertProgram(e) }
  const pick = (e: MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), n = nodeAt(graph, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
    if (n) open(n.entry)
  }
  const own = list.filter(e => !e.seed), byId = new Map(list.map(e => [e.id, e] as const))
  const chain: Entry[] = []
  for (let at = current ? byId.get(current) : undefined; at && chain.length < 16; at = at.parent ? byId.get(at.parent) : undefined) chain.push(at)
  return <Section title="REMIX" aside={`${list.length} programs · ${own.length} yours`}>
    {chain.length > 1 && <p className="ed-lineage" aria-label="Remix lineage">{chain.map((e, i) => <span key={e.id}>{i ? ' ← ' : ''}<b>{e.name}</b> #{e.id}</span>)}</p>}
    {current && chain.length <= 1 && <p className="ed-hint">{chain.length ? 'An original: nothing above it here.' : 'Not shared yet: COPY LINK adds it to the graph, under the program it came from.'}</p>}
    {/* a click on a node is the pointer's shortcut: every node is also a button in the list under the graph */}
    <div className="ed-graph"><canvas ref={ref} onClick={pick} role="img" aria-label={`Remix graph: ${list.length} programs; each one is also in the list below`} title="Open a program" style={{ aspectRatio: `${graph.grid.cols} / ${graph.grid.rows}` }} /></div>
    <ProgramLikes entries={list.filter(e => e.seed || e.id === current)} />
    <ul className="ed-mini-list ed-remixes" aria-label="Programs">{list.map(e => <li key={e.id}><button type="button" aria-current={e.id === current || undefined} title={e.seed ? 'example' : e.parent ? `remix of #${e.parent}` : 'original'} onClick={() => open(e)}>{e.name} <small>{e.seed ? 'example' : `#${e.id}${e.parent ? ` ← #${e.parent}` : ''}`}</small></button></li>)}</ul>
    {own.length > 0 && <div className="ed-row-btns"><button type="button" onClick={() => { clearGallery(); setCleared(n => n + 1) }}>CLEAR MY PROGRAMS</button></div>}
  </Section>
}

/** The frame / document links a frame came from (E5), as a graph (#31) with the chain and every node listed under it. */
export function LinkLineage({ f, version = 0 }: { f: EditorFrame; version?: number }) {
  const id = linkSource(f)
  // keyed by the frame's link too (read, not only listed: the React Compiler memoizes by what the callback reads)
  const links = useMemo(() => linksAt(`${version}:${id ?? ''}`), [version, id])
  const chain = useMemo(() => (id ? lineage(id, links) : []), [id, links])
  const tree = useMemo(() => (id ? linkGraph(id, links) : undefined), [id, links])
  const theme = useThemeTokens(), ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current, ctx = c?.getContext('2d')
    if (!c || !ctx || !tree) return
    const g = tree.graph.grid, k = Math.min(2, window.devicePixelRatio || 1)
    c.width = Math.round(g.cols * g.pitch! * k); c.height = Math.round(g.rows * g.pitch! * k)
    ctx.setTransform(k, 0, 0, k, 0, 0); ctx.fillStyle = theme.surface; ctx.fillRect(0, 0, c.width, c.height)
    renderCanvas(ctx, sampleLayers(tree.layers, g, graphStyle, theme))
    c.dataset.nodes = String(tree.graph.nodes.length); c.dataset.rows = String(tree.graph.slotRows)
  }, [tree, theme])
  const n = tree?.graph.nodes.length ?? 0
  return <Section title="LINK LINEAGE" aside={id ? `#${id}` : 'not from a link'}>
    {tree && <div className="ed-graph ed-graph--links"><canvas ref={ref} role="img" aria-label={`Link lineage: ${n} link${n === 1 ? '' : 's'}, listed below`} style={{ aspectRatio: `${tree.graph.grid.cols} / ${tree.graph.grid.rows}` }} /></div>}
    {chain.length ? <ol className="ed-lineage ed-lineage--list" aria-label="Link lineage">{chain.map((r, i) => <li key={r.id}>{i === 0 ? 'OPENED FROM' : 'REMIX OF'} <b>#{r.id}</b>{'name' in r ? ` · ${r.name} · ${r.kind === 'frame' ? 'frame' : `${r.frames} frames`}` : ' · not seen in this browser'}</li>)}</ol>
      : <p className="ed-hint">This frame was made here. Share it from EXPORT · LINK; a frame opened from a link and shared again records that link as its parent.</p>}
    {/* the graph as text: every node in it with its parent (the chain above holds only the frame's ancestors) */}
    {tree && n > 1 && <ul className="ed-lineage ed-lineage--list" aria-label="Every link in the graph">{familyText(tree.graph.nodes.map(x => x.entry)).map(r => <li key={r.id}>{r.text}</li>)}</ul>}
  </Section>
}
