/**
 * ⌘K / Ctrl-K command palette: fuzzy search over actions, views, boards and cards. Keyboard-first
 * (↑ ↓ Home End, Enter runs, Esc closes) and an ARIA combobox: the input owns a listbox and points
 * at the highlighted option with `aria-activedescendant`, so focus never leaves the input. Rows sit under a heading per
 * group (Boards, Pages, Actions, Cards; ARIA groups named by it), each with one name, a quiet line for a board's blurb
 * and quiet meta at the right (#682). The scrim is a non-modal `<dialog>` (`useModal`, #352, #683): focus stays inside
 * and goes back to the opener on close. On phones it is a sheet, and a history entry while open, so Back closes it
 * (src/site/history.ts, #38).
 */
import { startTransition, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { byGroup, rank } from './fuzzy'
import { PALETTE_GROUP_HEAD, sortedPaletteItems, type CommandApi } from './api'
import { peekBlurbs, useBlurbs } from '../useBlurbs'
import { emptyPaletteResults, PALETTE_MAX_ROWS, peekEmptyPaletteResults } from './viewCache'
import { useSwipeDown } from '../../hooks/useSwipeDown'
import { useModal } from '../Modal'
import { flag } from '../../site/flags'
import { track } from '../../site/analytics'
import { sheetEntry } from '../../site/history'
import { isPro, subscribePro } from '../../site/pro'
import { forPlatform } from '../../site/keys'

function Highlight({ text, hits }: { text: string; hits: number[] }): ReactNode {
  if (!hits.length) return text
  const set = new Set(hits), out: ReactNode[] = []
  let run = '', inHit = false
  const flush = (k: number) => { if (run) out.push(inHit ? <mark key={k}>{run}</mark> : run); run = '' }
  for (let i = 0; i < text.length; i++) { const h = set.has(i); if (h !== inHit) { flush(i); inHit = h } run += text[i] }
  flush(text.length)
  return out
}

// touch: open on the list, not the keyboard (cached media queries avoid re-parsing on each open, #683)
const coarseMql = typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)') : null
const coarse = () => coarseMql?.matches ?? false
/** Where the palette is a bottom sheet (src/site/mobile/phone.css). */
const phoneMql = typeof window !== 'undefined' ? window.matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)') : null
const MOD_K = forPlatform('Ctrl K')
/** Rows rendered on frame 1 so the open dialog paints under budget at 4x CPU; rest mount right after first paint (#683). */
const INITIAL_ROWS = 1
const MID_ROWS = 15
const MAX_ROWS = PALETTE_MAX_ROWS

/** Touch/phone helpers mounted only after frame 1 or on touch/phone screens so desktop open skips their effects (#683). */
function PhoneSheetBindings({ palRef, touch, onClose }: { palRef: RefObject<HTMLDivElement | null>; touch: boolean; onClose: () => void }) {
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useSwipeDown(palRef, onClose)
  useEffect(() => (phoneMql?.matches ? sheetEntry(() => close.current()) : undefined), [])
  return touch ? null : null
}

function BlurbLoader({ onLoad }: { onLoad: (b: Record<string, string>) => void }) {
  const m = useBlurbs()
  useEffect(() => { if (m) onLoad(m.boardBlurbs as Record<string, string>) }, [m, onLoad])
  return null
}

export function Palette({ api, hoveredCard, opener, deferFocus = false, onClose }: { api: CommandApi; hoveredCard?: string; opener?: HTMLElement | null; deferFocus?: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [limit, setLimit] = useState(INITIAL_ROWS)
  const [touch] = useState(coarse)
  const inputRef = useRef<HTMLInputElement>(null), listRef = useRef<HTMLDivElement>(null), palRef = useRef<HTMLDivElement>(null)
  const dialog = useModal(onClose, { modal: false, opener, deferFocus })
  useEffect(() => {
    let timer = 0, raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        timer = 0
        startTransition(() => setLimit(MID_ROWS))
        raf2 = requestAnimationFrame(() => startTransition(() => setLimit(MAX_ROWS)))
      }, 0)
    })
    return () => { cancelAnimationFrame(raf1); if (timer) window.clearTimeout(timer); cancelAnimationFrame(raf2) }
  }, [])
  const base = useId()
  const listId = `${base}-l`
  const full = limit > INITIAL_ROWS
  // Pro switched in the help sheet or another tab: the open list follows
  const pro = useSyncExternalStore(subscribePro, isPro, () => false)
  const fastEmpty = !full && !hoveredCard && !query ? peekEmptyPaletteResults(pro) : null
  const items = useMemo(() => (fastEmpty ? null : sortedPaletteItems(hoveredCard, pro)), [fastEmpty, hoveredCard, pro])
  const results = useMemo(() => (fastEmpty ?? (query.trim() ? byGroup(rank(items!, query, MAX_ROWS)) : emptyPaletteResults(items!))), [fastEmpty, items, query])
  const [loadedBlurbs, setLoadedBlurbs] = useState<Record<string, string> | undefined>(() => peekBlurbs()?.boardBlurbs as Record<string, string> | undefined)
  const blurbs = full ? (loadedBlurbs ?? (peekBlurbs()?.boardBlurbs as Record<string, string> | undefined)) : undefined
  const sel = Math.min(index, Math.max(0, results.length - 1))
  const shown = query.length > 0 || sel >= limit ? results : results.slice(0, limit)
  const optionId = (i: number) => `${base}-o${i}`

  // focus is placed by useModal via data-autofocus; skip scrollIntoView on initial mount (already at top)
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    listRef.current?.querySelector(`[id="${CSS.escape(optionId(sel))}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = (i: number) => { const r = results[i]; if (!r) return; onClose(); track('palette_command', { id: r.item.id }); r.item.run(api) }
  const onKey = (e: KeyboardEvent) => {
    const n = results.length
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((sel + 1) % Math.max(1, n)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((sel - 1 + n) % Math.max(1, n)) }
    else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); setIndex(0) }
    else if (e.key === 'End' && e.ctrlKey) { e.preventDefault(); setIndex(n - 1) }
    else if (e.key === 'PageDown') { e.preventDefault(); setIndex(Math.min(n - 1, sel + 8)) }
    else if (e.key === 'PageUp') { e.preventDefault(); setIndex(Math.max(0, sel - 8)) }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'Tab') e.preventDefault()
  }
  const first = !full && shown.length === 1 ? shown[0] : null
  // the rows under their headings (byGroup made each section one run, weak matches last), with their index in `results`
  const sections: { group: keyof typeof PALETTE_GROUP_HEAD; rows: { row: (typeof shown)[number]; i: number }[] }[] = []
  if (!first) {
    shown.forEach((row, i) => {
      const last = sections[sections.length - 1], group = row.section as keyof typeof PALETTE_GROUP_HEAD
      if (last?.group === group) last.rows.push({ row, i }); else sections.push({ group, rows: [{ row, i }] })
    })
  }
  return (
    <dialog ref={dialog} open aria-modal="true" className="pal-backdrop" aria-label="Command menu" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={palRef} className={full ? 'pal pal--glass' : 'pal'} tabIndex={-1} data-autofocus={touch ? '' : undefined}>
        {touch && <div className="sheet-grab pal-grab" data-sheet-grab aria-hidden="true"><i /></div>}
        <div className="pal-field">
          <span className="pal-prompt" aria-hidden="true">{MOD_K}</span>
          <input ref={inputRef} className="pal-input" data-autofocus={touch ? undefined : ''} role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={results.length ? optionId(sel) : undefined} aria-label="Search boards, cards and actions"
            placeholder="Search boards, cards, actions…" value={query} onChange={e => { setQuery(e.target.value); setIndex(0) }} onKeyDown={onKey} spellCheck={false} autoComplete="off" enterKeyHint="go" />
          <button type="button" className="pal-cancel" onClick={onClose}>CANCEL</button>
        </div>
        <div ref={listRef} id={listId} className={`pal-list${!query && limit < MAX_ROWS && results.length > INITIAL_ROWS ? ' pal-list--growing' : ''}`} role="listbox" aria-label="Results" data-sheet-scroll>
          {first ? (
            <div className="pal-sec" role="presentation">
              <div className="pal-head" id={`${base}-${first.section}`} aria-hidden="true">{PALETTE_GROUP_HEAD[first.section as keyof typeof PALETTE_GROUP_HEAD]}</div>
              <div role="group" aria-labelledby={`${base}-${first.section}`}>
                <div id={optionId(0)} role="option" aria-selected="true" className="pal-item pal-item--sel" onMouseDown={e => e.preventDefault()} onClick={() => run(0)}>
                  <span className="pal-main"><span className="pal-text" id={`${optionId(0)}-n`}>{first.item.text}</span></span>
                </div>
              </div>
            </div>
          ) : sections.map(({ group, rows }) => {
            const headId = `${base}-${group}`
            return <div key={group} className="pal-sec" role="presentation">
              <div className="pal-head" id={headId} aria-hidden="true">{PALETTE_GROUP_HEAD[group]}</div>
              <div role="group" aria-labelledby={headId}>
                {rows.map(({ row: { item, hits }, i }) => {
                  const id = optionId(i), blurb = item.board && blurbs?.[item.board]
                  // the name is the option's text (no aria-labelledby, so axe's label-content-name-mismatch holds): the
                  // blurb, the meta and the key are hidden from it and describe the option instead
                  const more = [blurb && `${id}-b`, item.meta && `${id}-m`, item.hint && `${id}-k`].filter(Boolean).join(' ')
                  return <div key={item.id} id={id} role="option" aria-selected={i === sel} aria-describedby={more || undefined}
                    className={`pal-item${i === sel ? ' pal-item--sel' : ''}`} onMouseMove={() => { if (i !== sel) setIndex(i) }} onMouseDown={e => e.preventDefault()} onClick={() => run(i)}>
                    <span className="pal-main">
                      <span className="pal-text" id={`${id}-n`}>{hits.length ? <Highlight text={item.text} hits={hits} /> : item.text}</span>
                      {blurb && <span className="pal-sub" id={`${id}-b`} aria-hidden="true">{blurb}</span>}
                    </span>
                    {item.meta && <span className="pal-meta" id={`${id}-m`} aria-hidden="true">{item.meta}</span>}
                    {item.hint && <kbd className="pal-hint" id={`${id}-k`} aria-hidden="true">{item.hint}</kbd>}
                  </div>
                })}
              </div>
            </div>
          })}
          {!results.length && <div className="pal-empty" role="option" aria-selected="false" aria-disabled="true">No match. Try a board (“levels”), a card (“queen”) or an action (“{flag('xray') ? 'xray' : 'skin'}”).</div>}
        </div>
        {/* one quiet line of keys, words and no keycaps (#682): the rows' own keys keep theirs */}
        {full && <footer className="pal-foot" aria-hidden="true"><span><b>↑ ↓</b> move</span><span><b>ENTER</b> run</span><span><b>ESC</b> close</span><span><b>`</b> dot shell</span></footer>}
        {full && <div className="sr-only" aria-live="polite">{results.length} results</div>}
        {full && (touch || phoneMql?.matches) && <PhoneSheetBindings palRef={palRef} touch={touch} onClose={onClose} />}
        {full && !blurbs && <BlurbLoader onLoad={setLoadedBlurbs} />}
      </div>
    </dialog>
  )
}
