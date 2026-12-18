/**
 * WALLPAPER (#133): pick a card, a scheme and accent, a size, the card's size and place on it, whether the unlit dot
 * grid shows behind it (off by default, #678) and whether its label row shows (off by default, #680), then download a
 * PNG or a looping video. A lazy chunk: the card menu's "Make
 * wallpaper" and the palette row load it on first use (src/components/palette/CommandLayer.tsx), so first load
 * carries only the menu row. A modal `<dialog>`: the page behind is inert, Escape closes it and focus goes back to the
 * opener. The maker's theme is its own; the site's stays. Reduced motion: the preview holds still and the format
 * starts on PNG. Rendering is ./wall.ts, the preview and its drag ./Preview.tsx, downloads ./export.ts. The download
 * reads the committed plan, the one the preview shows.
 */
import { useEffect, useId, useMemo, useState } from 'react'
import { Modal } from '../Modal'
import { CloseIcon } from '../icons'
import { sampleLayers } from '../../engine/sampler/gridSampler'
import { findPreset } from '../../widgets/manifest'
import { cardNames } from '../../widgets/names'
import { withChrome, type WidgetPreset } from '../../widgets/types'
import { toast } from '../xray/store'
import { boardTime } from '../xray/actions'
import { getTheme } from '../../site/theme/theme'
import { cardScheme } from '../../site/theme/polarity'
import { ACCENT_SPECS } from '../../site/theme/accents'
import { trackOf } from '../../site/theme/custom'
import type { AccentChoice, Scheme } from '../../site/theme/names'
import { reducedMotion } from '../../site/motion'
import { TEST_HOOKS } from '../../lib/testHooks'
import { FILLS, LOOP_SEARCH_S, fillPitch, findLoop, litCells, loopSource, pitchRange, planWall, wallLayers, wallSource, wallTheme, type Fill, type Loop, type WallCard, type WallSize } from './wall'
import { CUSTOM, SIZES, customSize, sizeOf } from './sizes'
import { save, wallPNG, wallVideo } from './export'
import { Accents, Hue, Seg } from './parts'
import { Preview, type PlaceMove } from './Preview'
import '../theme/picker.css'
import './wall.css'

/** The last download report, for the probes (test builds only). */
declare global { interface Window { __wallLast?: Record<string, unknown> } }

/** Where the maker opens: a card by id, with the mounted card's own layers and data when it came from its menu. */
export interface WallStart { id: string; preset?: WidgetPreset; card?: WallCard }
type Picked = { id: string; preset: WidgetPreset; card: WallCard }
type Format = 'png' | 'video'

const CARDS = Object.entries(cardNames).map(([id, [name]]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
const FILL_OPTS = [['s', 'SMALL'], ['m', 'MEDIUM'], ['l', 'LARGE']] as const
const SCHEME_OPTS = [['dark', 'DARK'], ['light', 'LIGHT']] as const
const FORMAT_OPTS = [['png', 'PNG'], ['video', 'VIDEO']] as const
const GRID_OPTS = [['off', 'OFF'], ['on', 'ON']] as const
const FIT_OPTS = [['card', 'CARD'], ['content', 'CONTENT']] as const
const cardOf = (p: WidgetPreset): WallCard => ({ layers: withChrome(p), grid: p.grid, style: p.style, data: { ...p.defaults } })
/** The clip's frame rate: the card's own, between 10 and 30. */
const fpsOf = (p: WidgetPreset) => Math.min(30, Math.max(10, p.fps ?? 30))
const secs = (frames: number, fps: number) => `${(frames / fps).toFixed(1)} s`

function loopNote(l: Loop, fps: number) {
  if (l.still) return 'This card holds still, so PNG only.'
  if (l.bounce) return `This card never repeats within ${LOOP_SEARCH_S} s, so the clip plays ${secs(l.frames / 2, fps)} forward, then back: ${secs(l.frames, fps)}.`
  const reps = l.frames / l.period
  return reps > 1 ? `${reps} loops of ${secs(l.period, fps)}: ${secs(l.frames, fps)} at ${fps} fps.` : `One loop: ${secs(l.frames, fps)} at ${fps} fps.`
}

export function WallpaperMaker({ start, onClose }: { start: WallStart; onClose: () => void }) {
  const titleId = useId()
  const [id, setId] = useState(start.id)
  const [picked, setPicked] = useState<Picked | null>(start.preset ? { id: start.id, preset: start.preset, card: start.card ?? cardOf(start.preset) } : null)
  const [missing, setMissing] = useState(false)
  const [site] = useState(getTheme)
  const [scheme, setScheme] = useState<Scheme>(site.resolved)
  const [accent, setAccent] = useState<AccentChoice>(site.accent)
  const [hue, setHue] = useState(site.custom?.hue ?? (site.accent === 'custom' ? 0 : ACCENT_SPECS[site.accent].hue))
  const [sizeId, setSizeId] = useState(() => (matchMedia('(max-width: 760px)').matches ? 'iphone' : '1440p'))
  const [custom, setCustom] = useState({ w: '1920', h: '1080' })
  const [fill, setFill] = useState<Fill>('m')
  // the unlit dot grid behind the card: off by default, the card on its plain surface (#678)
  const [dotGrid, setDotGrid] = useState<'off' | 'on'>('off')
  // the card's label row: off by default on a wallpaper, one switch for every card (tagged layers, #680)
  const [label, setLabel] = useState<'off' | 'on'>('off')
  const look = useMemo(() => ({ grid: dotGrid === 'on', label: label === 'on' }), [dotGrid, label])
  // with the label off, centre the lit cells instead of the card's box (the empty label row would sit off centre)
  const [fitTo, setFitTo] = useState<'card' | 'content'>('card')
  // the card's own size (output px a cell; null: the CARD SIZE quick pick's) and its move from the centre, in output px
  const [place, setPlace] = useState<{ pitch: number | null; dx: number; dy: number }>({ pitch: null, dx: 0, dy: 0 })
  const [reduce] = useState(reducedMotion)
  const [format, setFormat] = useState<Format>(reduce ? 'png' : 'video')
  const [loop, setLoop] = useState<{ key: string; loop: Loop } | null>(null)
  const [job, setJob] = useState<{ ctl: AbortController; done: number; total: number } | null>(null)
  const [note, setNote] = useState('')

  // a card picked from the list: its board chunk loads, then the card shows with its default data
  useEffect(() => {
    if (picked?.id === id) return
    let live = true
    findPreset(id).then(p => { if (!live) return; if (p) setPicked({ id, preset: p, card: cardOf(p) }); else setMissing(true) }, () => { if (live) setMissing(true) })
    return () => { live = false }
  }, [id, picked?.id])

  const preset = picked?.preset, animated = !!preset?.animated, fps = preset ? fpsOf(preset) : 30
  // a photo, the camera or a lit scene stays dark on light (it would print as a negative), as on the page
  const shownScheme = preset ? cardScheme(preset, scheme, 'oled') : scheme
  const theme = useMemo(() => wallTheme(shownScheme, accent, hue), [shownScheme, accent, hue])
  const customColor = useMemo(() => wallTheme(scheme, 'custom', hue).dotActive, [scheme, hue])
  const size = sizeOf(sizeId, customSize(custom.w, custom.h))
  const native = picked ? picked.card.grid.pitch ?? theme.gridPx : 4
  const lit = useMemo(() => (picked && !look.label && fitTo === 'content' ? litCells(picked.card, theme, false) : undefined), [picked, look.label, fitTo, theme])
  const placeAt = (s: WallSize) => {
    // a smaller size (the GIF fallback) keeps the same picture: pitch and offset scale with the width
    const k = s.w / size.w
    return { pitch: place.pitch === null ? undefined : place.pitch * k, dx: place.dx * k, dy: place.dy * k, snap: look.grid, lit }
  }
  const plan = useMemo(() => picked && planWall(picked.card.grid, native, size, FILLS[fill], placeAt(size)), [picked, native, size.w, size.h, fill, place, look.grid, lit]) // eslint-disable-line react-hooks/exhaustive-deps
  const range = picked ? pitchRange(picked.card.grid, size) : { min: 1, max: 1 }
  // the quick pick that matches the card's size, if one does
  const pick = picked && plan ? (Object.keys(FILLS) as Fill[]).find(f => fillPitch(picked.card.grid, native, size, FILLS[f]) === plan.pitch) : undefined
  const onPlace = (m: PlaceMove) => { setPlace(p => ({ pitch: m.pitch ?? p.pitch, dx: m.dx, dy: m.dy })); setNote('') }
  const src = useMemo(() => picked && plan && wallSource(picked.card, theme, plan, look), [picked, plan, theme, look])

  // the card's loop, read once per card when VIDEO is picked (on the card's own grid: the size doesn't change it)
  const loopKey = picked ? `${picked.id}|${fps}|${look.label}` : ''
  const thisLoop = loop?.key === loopKey ? loop.loop : null
  useEffect(() => {
    if (!picked || !animated || format !== 'video' || thisLoop) return
    let live = true
    const { card } = picked, layers = wallLayers(card, look.label)
    void findLoop(t => sampleLayers(layers({ t, data: card.data, pure: true }), card.grid, card.style, theme), { fps }).then(l => { if (live) setLoop({ key: loopKey, loop: l }) })
    return () => { live = false }
  }, [loopKey, format, animated]) // eslint-disable-line react-hooks/exhaustive-deps
  const videoOff = !animated || !!thisLoop?.still
  const shownFormat: Format = videoOff ? 'png' : format

  const report = (r: Record<string, unknown>) => { if (TEST_HOOKS) window.__wallLast = r }
  async function download() {
    if (job) return job.ctl.abort()
    if (!picked || !src || (shownFormat === 'video' && !thisLoop)) return
    const ctl = new AbortController(), t0 = performance.now()
    if (shownFormat === 'png') {
      setJob({ ctl, done: 0, total: 1 })
      try {
        const name = `${picked.id}-${size.w}x${size.h}.png`, blob = await wallPNG(src, animated ? boardTime() : 0)
        save(blob, name); report({ kind: 'png', w: size.w, h: size.h, ms: performance.now() - t0, bytes: blob.size })
        setNote(`Saved ${name}.`); toast(`${name} saved`)
      } catch (e) { setNote(`The PNG failed: ${(e as Error).message}`) } finally { setJob(null) }
      return
    }
    const { card } = picked, l = thisLoop!, at = (s: WallSize) => loopSource(wallSource(card, theme, planWall(card.grid, native, s, FILLS[fill], placeAt(s)), look), l, fps)
    setJob({ ctl, done: 0, total: l.frames })
    try {
      const clip = await wallVideo({ source: at, size, frames: l.frames, fps, signal: ctl.signal, onProgress: (done, total) => setJob(j => j && { ...j, done, total }) })
      const name = `${picked.id}-${clip.width}x${clip.height}.${clip.ext}`
      save(clip.blob, name); report({ kind: clip.ext, w: clip.width, h: clip.height, ms: performance.now() - t0, frames: clip.frames, fps, period: l.period, exact: l.exact, bounce: l.bounce, durationMs: clip.durationMs, via: clip.via })
      setNote(`Saved ${name}, ${secs(clip.frames, fps)}${clip.ext === 'gif' ? ': this browser records no video, so it is a GIF' : ''}.`); toast(`${name} saved`)
    } catch (e) { setNote((e as Error).name === 'AbortError' ? 'Cancelled.' : `The video failed: ${(e as Error).message}`) } finally { setJob(null) }
  }

  const status = job ? (shownFormat === 'png' ? 'Drawing the PNG.' : `Recording frame ${job.done} of ${job.total}.`)
    : note || (missing ? 'This card could not load.' : shownFormat === 'png' ? `A ${size.w} × ${size.h} px PNG.` : thisLoop ? loopNote(thisLoop, fps) : 'Finding the card\'s loop.')
  const busy = !!job, waiting = !picked || (shownFormat === 'video' && !thisLoop)
  return <Modal className="wall-scrim" aria-labelledby={titleId} onClose={onClose}>
    <div className="wall">
      <header className="wall-head">
        <h2 id={titleId}>WALLPAPER</h2>
        <span className="wall-dims">{size.w} × {size.h}</span>
        <button type="button" className="wall-close" aria-label="Close" onClick={onClose}><span className="glyph-mark"><CloseIcon /></span></button>
      </header>
      <div className="wall-main">
        <figure className="wall-preview">
          {src && plan && <Preview src={src} plan={plan} label={`Preview: ${preset?.name ?? 'card'} on a ${size.w} by ${size.h} wallpaper`} animated={animated} reduce={reduce} fps={fps}
            snap={look.grid} range={range} busy={busy} onPlace={onPlace} />}
        </figure>
        <div className="wall-form theme-ctl">
          {/* rows are divs: the site's global `label` rule is a three-column grid (chrome.css) */}
          <div className="wall-row"><span id={`${titleId}-card`}>CARD</span>
            <select className="field" aria-labelledby={`${titleId}-card`} data-autofocus value={id} onChange={e => { setId(e.currentTarget.value); setMissing(false); setNote('') }} disabled={busy}>
              {CARDS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="wall-row"><span id={`${titleId}-size`}>SIZE</span>
            <select className="field" aria-labelledby={`${titleId}-size`} value={sizeId} onChange={e => { setSizeId(e.currentTarget.value); setNote('') }} disabled={busy}>
              {(['Phone', 'Screen'] as const).map(g => <optgroup key={g} label={g}>
                {SIZES.filter(s => s.group === g).map(s => <option key={s.id} value={s.id}>{s.label} · {s.w} × {s.h}</option>)}
              </optgroup>)}
              <option value={CUSTOM}>Custom</option>
            </select>
          </div>
          {sizeId === CUSTOM && <div className="wall-custom">
            <input className="field" type="number" inputMode="numeric" min={240} max={7680} step={2} aria-label="Width in pixels" value={custom.w}
              onChange={e => { const w = e.currentTarget.value; setCustom(c => ({ ...c, w })) }} onBlur={() => setCustom({ w: String(size.w), h: String(size.h) })} disabled={busy} />
            <span aria-hidden="true">×</span>
            <input className="field" type="number" inputMode="numeric" min={240} max={7680} step={2} aria-label="Height in pixels" value={custom.h}
              onChange={e => { const h = e.currentTarget.value; setCustom(c => ({ ...c, h })) }} onBlur={() => setCustom({ w: String(size.w), h: String(size.h) })} disabled={busy} />
          </div>}
          <div className="wall-row"><span>SCHEME</span><Seg label="Scheme" value={scheme} options={SCHEME_OPTS} onPick={setScheme} /></div>
          <div className="wall-row"><span>ACCENT</span><Accents scheme={shownScheme} value={accent} customColor={customColor} onPick={setAccent} /></div>
          {accent === 'custom' && <Hue hue={hue} track={trackOf(scheme)} color={customColor} onHue={setHue} />}
          {shownScheme !== scheme && <p className="wall-note">This card stays dark on light, as on the page.</p>}
          <div className="wall-row"><span>CARD SIZE</span><Seg label="Card size" value={pick ?? ''} options={FILL_OPTS} onPick={f => { setFill(f); setPlace(p => ({ ...p, pitch: null })) }} />
            {plan && range.max > range.min && <input className="wall-range" type="range" min={range.min} max={range.max} step={1} value={plan.pitch} aria-label="Card size in pixels a dot"
              aria-valuetext={`${plan.pitch} px a dot, ${plan.cols * plan.pitch} by ${plan.rows * plan.pitch}`} onChange={e => onPlace({ dx: place.dx, dy: place.dy, pitch: +e.currentTarget.value })} disabled={busy} />}
          </div>
          <div className="wall-row"><span>POSITION</span>
            <div className="wall-place">
              <span className="wall-dims">{plan ? `${plan.x - plan.cx}, ${plan.y - plan.cy} px` : ''}</span>
              <button type="button" className="btn wall-centre" onClick={() => onPlace({ dx: 0, dy: 0 })} disabled={busy || !plan || (plan.x === plan.cx && plan.y === plan.cy)}>CENTRE</button>
            </div>
          </div>
          <div className="wall-row"><span>DOT GRID</span><Seg label="Dot grid" value={dotGrid} options={GRID_OPTS} onPick={setDotGrid} /></div>
          <div className="wall-row"><span>LABEL</span><Seg label="Label" value={label} options={GRID_OPTS} onPick={setLabel} /></div>
          {label === 'off' && <div className="wall-row"><span>CENTRE ON</span><Seg label="Centre on" value={fitTo} options={FIT_OPTS} onPick={setFitTo} /></div>}
          <div className="wall-row"><span>FORMAT</span><Seg label="Format" value={shownFormat} options={FORMAT_OPTS} onPick={f => { setFormat(f); setNote('') }} off={f => f === 'video' && videoOff} /></div>
          <p className="wall-note" role="status">{status}</p>
          <button type="button" className="btn wall-go" aria-disabled={!busy && waiting ? true : undefined} onClick={() => void download()}>
            {busy ? (shownFormat === 'png' ? 'DRAWING' : 'CANCEL') :`DOWNLOAD ${shownFormat === 'png' ? 'PNG' : 'VIDEO'}`}
          </button>
        </div>
      </div>
    </div>
  </Modal>
}
