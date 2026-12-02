/**
 * ⌘K / Ctrl-K command palette: fuzzy search over actions, views, boards and cards. Keyboard-first
 * (↑ ↓ Home End, Enter runs, Esc closes) and an ARIA combobox: the input owns a listbox and points
 * at the highlighted option with `aria-activedescendant`, so focus never leaves the input. The scrim is a modal
 * `<dialog>` (`useModal`, #352): the page behind is inert, and focus goes back to the opener on close. On phones it
 * is a sheet, and a history entry while open, so Back closes it (src/site/history.ts, #38).
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import { rank } from './fuzzy'
import { allBoards, paletteItems, type CommandApi, type PaletteItem } from './api'
import type { BoardDef } from '../../widgets/manifest'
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

// touch: open on the list, not the keyboard
const coarse = () => window.matchMedia('(pointer: coarse)').matches
/** Where the palette is a bottom sheet (src/site/mobile/phone.css). */
const PHONE = '(max-width: 760px), (max-height: 500px) and (pointer: coarse)'
// boards and places first on every pointer (#41, C5): people open the palette to go somewhere
const ORDER: Record<PaletteItem['group'], number> = { Board: 0, View: 1, Action: 2, Card: 3 }

export function Palette({ api, hoveredCard, onClose }: { api: CommandApi; hoveredCard?: string; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null), listRef = useRef<HTMLUListElement>(null), palRef = useRef<HTMLDivElement>(null)
  const dialog = useModal(onClose)
  useSwipeDown(palRef, onClose) // phones: the palette is a sheet
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => (window.matchMedia(PHONE).matches ? sheetEntry(() => close.current()) : undefined), [])
  const listId = useId(), base = useId()
  // boards come from the manifest at once; their cards join the search when the board chunks have loaded
  const [boards, setBoards] = useState<BoardDef[]>([])
  useEffect(() => { let live = true; allBoards().then(b => { if (live) setBoards(b) }, () => {}); return () => { live = false } }, [])
  const [touch] = useState(coarse)
  // Pro switched in the help sheet or another tab: the open list follows
  const pro = useSyncExternalStore(subscribePro, isPro, () => false)
  const items = useMemo(() => {
    return paletteItems(hoveredCard, boards, pro).filter(item => pro || !item.pro).map((item, i) => ({ item, i })).sort((a, b) => ORDER[a.item.group] - ORDER[b.item.group] || a.i - b.i).map(x => x.item)
  }, [hoveredCard, boards, pro])
  const results = useMemo(() => rank(items, query, 60), [items, query])
  const sel = Math.min(index, Math.max(0, results.length - 1))
  const optionId = (i: number) => `${base}-o${i}`

  // a touch opens on the list (the sheet itself takes focus): the keyboard comes up when the field is tapped
  useEffect(() => { if (touch) palRef.current?.focus(); else inputRef.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { listRef.current?.querySelector(`[id="${CSS.escape(optionId(sel))}"]`)?.scrollIntoView({ block: 'nearest' }) }, [sel]) // eslint-disable-line react-hooks/exhaustive-deps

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
  // a group's first row gets the separator gap
  const heads = results.map((r, i) => i === 0 || results[i - 1].item.group !== r.item.group)
  return (
    <dialog ref={dialog} className="pal-backdrop" aria-label="Command palette" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={palRef} className="pal" tabIndex={-1}>
        <div className="sheet-grab pal-grab" data-sheet-grab aria-hidden="true"><i /></div>
        <div className="pal-field">
          <span className="pal-prompt" aria-hidden="true">{forPlatform('Ctrl K')}</span>
          <input ref={inputRef} className="pal-input" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={results.length ? optionId(sel) : undefined} aria-label="Search boards, cards and actions"
            placeholder="Search boards, cards, actions…" value={query} onChange={e => { setQuery(e.target.value); setIndex(0) }} onKeyDown={onKey} spellCheck={false} autoComplete="off" enterKeyHint="go" />
          <button type="button" className="pal-cancel" onClick={onClose}>CANCEL</button>
        </div>
        <ul ref={listRef} id={listId} className="pal-list" role="listbox" aria-label="Results" data-sheet-scroll>
          {results.map(({ item, hits }, i) => {
            const head = heads[i] ? item.group : ''
            return <li key={item.id} id={optionId(i)} role="option" aria-selected={i === sel} className={`pal-item${i === sel ? ' pal-item--sel' : ''}`}
              data-group={head || undefined} onMouseMove={() => { if (i !== sel) setIndex(i) }} onMouseDown={e => e.preventDefault()} onClick={() => run(i)}>
              <span className="pal-group">{item.group.toUpperCase()}</span>
              <span className="pal-text"><Highlight text={item.text} hits={hits} /></span>
              {item.hint && <kbd className="pal-hint">{item.hint}</kbd>}
            </li>
          })}
          {!results.length && <li className="pal-empty" role="option" aria-selected="false" aria-disabled="true">No match. Try a board (“levels”), a card (“queen”) or an action (“{flag('xray') ? 'xray' : 'skin'}”).</li>}
        </ul>
        <footer className="pal-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>ENTER</kbd> run</span><span><kbd>ESC</kbd> close</span><span><kbd>`</kbd> dot shell</span></footer>
        <div className="sr-only" aria-live="polite">{results.length} results</div>
      </div>
    </dialog>
  )
}
