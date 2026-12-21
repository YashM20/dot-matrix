/**
 * DotCanvas's transient starts (./transients.ts has the transients and draws their frames): the entrance state, a tick
 * burst, data springs, the change dissolve, the exit and the dot migration, each in a layout effect.
 */
import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { sharedClock } from '../engine/clock'
import { DataSprings, ease } from '../engine/motion'
import type { DotInstance, Layer } from '../engine'
import type { WidgetContext } from '../widgets/types'
import type { ControlInput } from '../hooks/useControlInput'
import type { DotCanvasProps } from './DotCanvas'
import { INPUT_CUT_MS, sameFrame, type Transient } from './transients'

const EXIT_MS = 220
const MIGRATE_MS = 640
// the dot migration (engine/migrate): its own chunk, fetched by the first card given a `migrate` target
type MigrateModule = typeof import('../engine/migrate/migrate')
let migrateModule: MigrateModule | null = null, migrateLoading: Promise<MigrateModule> | null = null
const loadMigrate = () => (migrateLoading ??= import('../engine/migrate/migrate').then(m => (migrateModule = m), (error: unknown) => { migrateLoading = null; throw error }))
/** Data-spring half-life (s): a value closes half the distance to its new target in this time. */
const SPRING_HALFLIFE = .12

export interface TransientProps extends Pick<DotCanvasProps, 'burst' | 'animated' | 'springKeys' | 'handover' | 'exit' | 'migrate'> {
  enterSpec: DotCanvasProps['enter']
  tick: number
  layers: ((ctx: WidgetContext) => Layer[]) | undefined
  reducedMotion: boolean
  ready: boolean
  dotsReady: boolean
  live: boolean
  dots: DotInstance[]
  transient: Transient['kind'] | null
  setTransient: Dispatch<SetStateAction<Transient['kind'] | null>>
  change: NonNullable<DotCanvasProps['change']>
  dataKey: string
  input: ControlInput
}

/**
 * Starts the card's transients from its props and the frame on screen. Returns the running one (`transientRef`),
 * the frame on screen (`shownRef`) and the data springs.
 */
export function useTransients({ enterSpec, tick, burst, layers, animated, reducedMotion, ready, dotsReady, live, dots, transient, setTransient, change, dataKey, springKeys, handover, input, exit, migrate }: TransientProps) {
  // not compiled, on purpose: the body is effects with hand-kept deps, so the compiler's memo slots would buy little and
  // cost first-load bytes (DotCanvas is first-load; compiling this and its two siblings put it over the 150 kB budget).
  // DotCanvas itself compiles. scripts/verify/compiler.ts keeps both sides as they are
  'use no memo'
  // the ref drives frames; the `transient` state only keeps the canvas renderer mounted while one runs
  // Transients start in layout effects on purpose (#207): each one starts from the frame on screen (`shownRef`) and
  // hands the clock a ref, and neither may be read or written during render. A `key` would remount the card and
  // drop that frame. The clock callbacks end them (`applyTransient`), like any subscription would.
  const transientRef = useRef<Transient | null>(enterSpec ? { kind: 'enter', t0: null } : null)
  const shownRef = useRef<DotInstance[]>(dots), firstRef = useRef(true)
  // tick burst: a static card runs live for a moment after the tick (declared before the dissolve so it wins)
  const tickRef = useRef(tick)
  useLayoutEffect(() => {
    if (tickRef.current === tick) return
    tickRef.current = tick
    if (!burst || !layers || animated || reducedMotion || !ready || transientRef.current?.kind === 'exit') return
    transientRef.current = { kind: 'burst', t0: null, seconds: burst }
    setTransient('burst')
    // only a new `tick` gets past the first line: the other deps re-run it as a no-op
  }, [tick, burst, layers, animated, reducedMotion, ready, setTransient])

  // data springs: re-target on every data change; a static card runs a `spring` transient that
  // re-samples with the interpolated values (and skips the dissolve), a live card reads them per frame
  const springsRef = useRef<DataSprings | null>(null), springGoalRef = useRef(''), springKickRef = useRef(false)
  const springKey = springKeys?.join(',') ?? ''
  // re-targets the springs on a data change only. What else it reads (ready, live, change, the input refs) decides how that
  // change lands; the frames it starts sample in `applyTransient`, from the latest render
  useLayoutEffect(() => {
    springKickRef.current = false
    if (!springKey) return
    const all = JSON.parse(dataKey) as Record<string, number>, target: Record<string, number> = {}
    for (const k of springKey.split(',')) if (typeof all[k] === 'number') target[k] = all[k]
    if (!springsRef.current) springsRef.current = new DataSprings(SPRING_HALFLIFE)
    const goal = JSON.stringify(target), springs = springsRef.current
    const moved = springGoalRef.current !== '' && springGoalRef.current !== goal
    springGoalRef.current = goal
    const now = sharedClock().time()
    // reduced motion / not yet entered / mid-entrance: jump straight to the new values
    if (reducedMotion || !ready || change === false || transientRef.current?.kind === 'enter') { springsRef.current = new DataSprings(SPRING_HALFLIFE); springsRef.current.set(target, now); return }
    // an active pointer drag owns its key and its demo handover directly until release
    const drag = input.dragKeys.current
    springs.set(target, now, drag.size ? k => drag.has(k) || k === handover : undefined)
    if (!moved || live || !layers || springs.settled(now)) return
    transientRef.current = { kind: 'spring', t0: null, data: all }
    springKickRef.current = true
    setTransient('spring')
  }, [dataKey, springKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // a new static frame (data edit, minute tick) dissolves from what is on screen now
  useLayoutEffect(() => {
    if (!ready) return
    if (live) { shownRef.current = dots; return }
    if (!dotsReady) return
    if (firstRef.current) { firstRef.current = false; shownRef.current = dots; return }
    if (sameFrame(shownRef.current, dots)) return
    if (springKickRef.current) { springKickRef.current = false; shownRef.current = dots; return }
    // direct manipulation (drag, key, hover, press) answers at once instead of dissolving
    if (performance.now() - input.inputAt.current < INPUT_CUT_MS) { shownRef.current = dots; return }
    const running = transientRef.current?.kind
    if (change !== false && !reducedMotion && (!running || running === 'change') && shownRef.current.length) {
      transientRef.current = { kind: 'change', t0: null, prev: shownRef.current }
      setTransient('change')
    }
    shownRef.current = dots
    // every pass leaves `shownRef` on `dots`, so a re-run for `change` or `reducedMotion` alone stops at `sameFrame`
  }, [dots, ready, dotsReady, live, change, reducedMotion, input.inputAt, setTransient])

  // exit: dissolve out and hold blank; if the exit is called off (user came back), enter again
  const exitKey = exit && !reducedMotion ? `${exit.delay}|${exit.mask ?? ''}|${exit.duration ?? ''}` : ''
  // the state follows `exitKey` in render (React's "adjust state when a prop changes"), so the exit costs no second commit.
  // Seen as '' at mount, so a card that mounts mid-exit starts it. `exitKey` is `exit` by value: a board hands a new
  // `exit` object each render, and that must not restart the exit
  const [exitSeen, setExitSeen] = useState('')
  if (exitSeen !== exitKey) {
    setExitSeen(exitKey)
    if (exitKey) setTransient('exit')
    else if (transient === 'exit') setTransient('enter')
  }
  // and the ref the clock reads follows it before paint, in the same commit (the state and the ref name the same kind)
  useLayoutEffect(() => {
    if (exitKey && exit) transientRef.current = { kind: 'exit', t0: null, delay: exit.delay, mask: exit.mask, duration: exit.duration ?? EXIT_MS }
    else if (transientRef.current?.kind === 'exit') transientRef.current = { kind: 'enter', t0: null }
    // keyed on `exitKey` for the reason above; `exit` is read only when the key says it changed
  }, [exitKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // migrate: fly the frame on screen into the target's dots and hold; cleared → fly back to the frame
  const migrateKey = migrate?.key ?? '', migrateTo = useRef<DotInstance[] | null>(null)
  // keyed on `migrate.key`, the prop's contract (a new key re-targets): `migrate` is a new object each render
  useLayoutEffect(() => {
    const start = (migrateDots: MigrateModule['migrate']) => {
      if (transientRef.current?.kind === 'exit') return
      const running = transientRef.current?.kind
      if (migrate) {
        migrateTo.current = migrate.to
        const m = migrateDots(shownRef.current, migrate.to, { stagger: .3, arc: .12, ease: ease.emphasized, ...migrate.options })
        transientRef.current = { kind: 'migrate', t0: null, m, delay: reducedMotion ? 0 : migrate.delay ?? 0, duration: reducedMotion ? 0 : migrate.duration ?? MIGRATE_MS, back: false, out: [] }
        setTransient('migrate')
      } else if (running === 'migrate' && migrateTo.current) {
        if (reducedMotion) { transientRef.current = null; setTransient(null); return }
        const m = migrateDots(migrateTo.current, shownRef.current, { stagger: .3, arc: .12, ease: ease.emphasized })
        transientRef.current = { kind: 'migrate', t0: null, m, delay: 0, duration: MIGRATE_MS, back: true, out: [] }
        setTransient('migrate')
      }
    }
    if (migrateModule) { start(migrateModule.migrate); return }
    if (!migrate) return // nothing ever migrated on this page: nothing to fly back
    let current = true
    loadMigrate().then(m => { if (current) start(m.migrate) }, (error: unknown) => console.error('DotCanvas: migrate failed to load', error))
    return () => { current = false }
  }, [migrateKey]) // eslint-disable-line react-hooks/exhaustive-deps

  return { transientRef, shownRef, springsRef, springKey }
}
