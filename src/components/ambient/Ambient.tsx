/**
 * Ambient mode's view (#667, the lazy half of src/site/ambient.tsx): one card over the whole screen and nothing else.
 *  - The card: `card`, or today's (src/site/daily.ts over `ambientCards`), which moves on at local midnight.
 *  - Size: the largest that keeps the dots on the grid. The pitch is the card's own times a whole number; a card
 *    too big for the screen at its own pitch takes the largest whole-pixel pitch that fits.
 *  - The page under it is hidden (`display: none`), so its cards stop drawing while this one runs.
 *  - The cursor hides when still. A wake lock keeps the screen on where the browser allows it; it lets go when the tab
 *    hides and is asked for again when it shows.
 *  - Esc, a tap or Back leaves. The card takes no input here: the whole screen is the one way out.
 * Reduced motion shows the card's still frame, as everywhere (DotCanvas).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { dot480 } from '../../engine/theme/tokens'
import { pick, useLiveData } from '../../data/useLiveData'
import type { Source } from '../../data/source'
import { catalog } from '../../widgets/catalog'
import { ambientCards } from '../../widgets/ambient'
import { loadBoard, resolveCardId } from '../../widgets/manifest'
import { atWidth, type WidgetPreset } from '../../widgets/types'
import { resolveWidget } from '../../site/routes'
import { dailyCard, msToMidnight } from '../../site/daily'
import { ambientPitch, closeAmbient } from '../../site/ambient-open'
import { DotWidget } from '../DotWidget'
import './Ambient.css'

/** Board sources a card may read here: local ones only (the tilt hub, the pond's day), as scripts/widgets/ambient.ts. */
const LOCAL = new Set(['light', 'pond-day'])
/** The cursor hides after this long without moving. */
const STILL_MS = 2500

/** Today's card slug, re-read at each local midnight. */
function useToday(): string | undefined {
  const [day, setDay] = useState(() => dailyCard(ambientCards))
  useEffect(() => {
    let id = 0
    const arm = () => { id = window.setTimeout(() => { setDay(dailyCard(ambientCards)); arm() }, msToMidnight()) }
    arm()
    return () => window.clearTimeout(id)
  }, [])
  return day
}

const onResize = (cb: () => void) => { addEventListener('resize', cb); return () => removeEventListener('resize', cb) }
const useViewport = (): [number, number] => {
  const s = useSyncExternalStore(onResize, () => `${innerWidth}x${innerHeight}`, () => '0x0')
  const [w, h] = s.split('x').map(Number)
  return [w, h]
}

/** A screen wake lock while the tab shows; let go when it hides and when the view leaves. */
function useWakeLock() {
  useEffect(() => {
    type Lock = { release(): Promise<void>; released?: boolean }
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Lock> } }
    if (!nav.wakeLock) return
    let lock: Lock | undefined, live = true
    const take = () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return
      nav.wakeLock!.request('screen').then(l => { if (live) lock = l; else void l.release() }, () => { /* refused: battery saver, no permission */ })
    }
    const onVis = () => {
      if (document.visibilityState === 'visible') take()
      else { void lock?.release().catch(() => {}); lock = undefined }
    }
    take()
    document.addEventListener('visibilitychange', onVis)
    return () => { live = false; document.removeEventListener('visibilitychange', onVis); void lock?.release().catch(() => {}) }
  }, [])
}

type Loaded = { slug: string; preset: WidgetPreset; sources?: readonly Source[] }

export function Ambient({ card, onLeave = closeAmbient }: { card: string; onLeave?: () => void }) {
  const today = useToday()
  // a named card that resolves, else today's
  const named = card ? resolveWidget({ key: card, scope: '' }, catalog, resolveCardId) : undefined
  const slug = named?.slug ?? today, board = named?.board ?? catalog.find(r => r[0] === slug)?.[2]
  const [loaded, setLoaded] = useState<Loaded>()
  useEffect(() => {
    if (!slug || !board) return
    let live = true
    loadBoard(board).then(b => {
      const preset = b.items.find(p => p.id === slug), sources = b.sources?.filter(s => LOCAL.has(s.id))
      if (live && preset) setLoaded({ slug, preset, sources: sources?.length ? sources : undefined })
    }, () => { /* the chunk failed: the screen stays dark, Esc or a tap still leaves */ })
    return () => { live = false }
  }, [slug, board])
  const shown = loaded?.slug === slug ? loaded : undefined

  // the page under it: hidden while this is up, its scroll put back after
  useEffect(() => {
    const root = document.documentElement, y = scrollY
    root.dataset.ambient = ''
    return () => { delete root.dataset.ambient; scrollTo({ top: y, behavior: 'instant' }) }
  }, [])
  useWakeLock()
  // one way out per visit: Esc and the end of the full screen can both fire, and a second Back would leave the site
  const gone = useRef(false)
  const out = useCallback(() => { if (!gone.current) { gone.current = true; onLeave() } }, [onLeave])
  // Esc leaves. In the browser's full screen (openAmbient asks for it) Esc only ends the full screen, so that leaves too;
  // leaving any other way ends the full screen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); out() } }
    let full = !!document.fullscreenElement
    const onFull = () => { if (full && !document.fullscreenElement) out(); full = !!document.fullscreenElement }
    addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFull)
    return () => {
      removeEventListener('keydown', onKey)
      document.removeEventListener('fullscreenchange', onFull)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }
  }, [out])
  // the cursor hides when still
  const [still, setStill] = useState(false)
  const timer = useRef(0)
  useEffect(() => {
    const move = () => { setStill(false); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setStill(true), STILL_MS) }
    move()
    addEventListener('pointermove', move)
    return () => { removeEventListener('pointermove', move); window.clearTimeout(timer.current) }
  }, [])
  // the button takes focus, so Enter or Space leaves too and a screen reader lands on it
  const leave = useRef<HTMLButtonElement>(null)
  useEffect(() => { leave.current?.focus({ preventScroll: true }) }, [])

  const preset = shown?.preset
  return createPortal(<div className={`amb${still ? ' amb--still' : ''}`}>
    {shown && <Card key={shown.slug} {...shown} />}
    <button ref={leave} type="button" className="amb-leave" aria-label={preset ? `${preset.name}, full screen. Leave ambient mode` : 'Leave ambient mode'} onClick={out} />
  </div>, document.body)
}

/** The card at the largest on-grid size the screen holds, with its local sources. */
function Card({ slug, preset, sources }: Loaded) {
  const data = useLiveData(sources)
  const [w, h] = useViewport()
  const form = atWidth(preset, w), native = form.grid.pitch ?? dot480.gridPx
  const pitch = ambientPitch(native, form.grid.cols, form.grid.rows, w, h)
  return <div className="amb-card" style={{ '--amb-w': `${form.grid.cols * pitch}px` } as CSSProperties} data-card={slug} data-pitch={pitch}>
    <DotWidget type={preset.id} preset={preset} density={pitch} data={sources ? pick(data, preset.defaults) : undefined} />
  </div>
}
