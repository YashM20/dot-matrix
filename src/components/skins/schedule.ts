/**
 * One animation-frame loop for every display stage on the page (#583), instead of one loop per card.
 * While the page keeps the display's frame rate, every stage that asked renders every frame, as when each stage had its
 * own loop. Once frames run long (the gap between back-to-back frames over 1.5 display frames, twice in a row), the
 * stages take turns: each frame renders them oldest first until the next would take the frame past `share` of a display
 * frame, counted from the frame's start (so the clock's card draws count too). At least one stage renders per frame,
 * and the ones left over go first next frame, so none starves. Turns end once every due stage fits that budget for
 * 30 frames in a row. A stage's own time keeps running, so a stage that waits a frame draws the right moment (the CRT's
 * afterglow decays by the real gap).
 * A stage scrolled out of view (`visible` false) is parked after its first render and asks again when it comes back.
 * Plain TypeScript (no React), so `scripts/verify/skins.ts` runs it in Node with a fake frame source.
 */

export interface StageJob {
  /** Draw one display frame; true while the stage needs more frames (afterglow, power-on). */
  render(): boolean
  /** False while the overlay is out of view: its renders wait until it comes back. */
  visible: boolean
}
export interface StageScheduler {
  /** Ask for a render of `job` on the next frame (no-op while it is already waiting). */
  request(job: StageJob): void
  /** Forget `job` (unmount, a new stage): it renders no more until asked again. */
  cancel(job: StageJob): void
  /** The job's overlay came into view or left it: a parked job that still wanted frames asks again. */
  shown(job: StageJob): void
  /** Jobs waiting for a frame (tests). */
  pending(): number
  /** True while frames run long and the stages take turns (tests, probes). */
  turns(): boolean
}
export interface SchedulerOptions {
  raf?: (cb: (time: number) => void) => number
  now?: () => number
  /** While taking turns: the share of a display frame the stages may fill, counted from the frame's start. */
  share?: number
}

/** Taking turns, the stages get half a display frame: the rest is the clock's cards, style, paint and compositing. */
export const STAGE_SHARE = .5
/** A gap between back-to-back frames over this many display frames is a long frame. */
const LONG = 1.5
/** Long frames in a row before the stages take turns, and frames in a row that fit before they stop. */
const LONG_RUN = 2, FIT_RUN = 30
/** The longest display frame assumed (60 Hz): a 120 Hz display shows its shorter frame in the gaps. */
const MAX_FRAME_MS = 1000 / 60

interface Slot { cost: number; drawn: boolean; parked: boolean; queued: boolean }

export function createStageScheduler(o: SchedulerOptions = {}): StageScheduler {
  const raf = o.raf ?? (cb => requestAnimationFrame(cb)), now = o.now ?? (() => performance.now()), share = o.share ?? STAGE_SHARE
  const slots = new WeakMap<StageJob, Slot>()
  let queue: StageJob[] = [], handle = 0
  let avg = 0 // ms of a render on this page, the guess for a stage not yet drawn
  // the display's frame (ms): the shortest gap seen between back-to-back frames, at most a 60 Hz frame (a page that
  // drops frames from the start shows no shorter gap), let up slowly so a slower display is found again; `last` is the
  // previous frame's start when that frame asked for this one (else no gap to read)
  let display = 0, last = -1, long = 0, fit = 0, taking = false
  const slotOf = (job: StageJob): Slot => { let s = slots.get(job); if (!s) slots.set(job, s = { cost: 0, drawn: false, parked: false, queued: false }); return s }
  const wake = () => { if (!handle && queue.length) handle = raf(flush) }

  function flush(time: number) {
    handle = 0
    // the frame's start: the rAF timestamp, unless it is in the future or stale (another time base, a long task before)
    const t = now(), start = time <= t && t - time < 100 ? time : t
    if (last >= 0) {
      const gap = start - last
      if (gap >= 4 && gap < 250) {
        display = Math.min(display ? display + .02 : MAX_FRAME_MS, gap, MAX_FRAME_MS)
        if (gap > display * LONG) { if (++long >= LONG_RUN && !taking) { taking = true; fit = 0 } } else long = 0
      }
    }
    const budget = taking && display ? display * share : Infinity
    const jobs = queue, again: StageJob[] = []
    queue = []
    let i = 0, rendered = 0
    for (; i < jobs.length; i++) {
      const job = jobs[i], s = slots.get(job)
      if (!s?.queued) continue
      // out of view: park it once its first frame is drawn (the power-on clock starts on that render, so a card scrolled
      // to later is already settled, as it was before), and let `shown` bring it back
      if (!job.visible && s.drawn) { s.queued = false; s.parked = true; continue }
      if (rendered > 0 && now() - start + (s.drawn ? s.cost : avg) > budget) break
      s.queued = false
      // a stage that throws stops asking (its card keeps its last display frame); the other stages still render
      const t0 = now()
      let more = false
      try { more = job.render() } catch (error) { console.error('display stage: render failed', error) }
      const ms = now() - t0
      s.cost = s.drawn ? s.cost * .7 + ms * .3 : ms; s.drawn = true; rendered++
      avg = avg ? avg * .8 + ms * .2 : ms
      if (more) { s.queued = true; again.push(job) }
    }
    // taking turns ends once every due stage fitted the budget for FIT_RUN frames in a row
    if (taking) { if (i < jobs.length) fit = 0; else if (++fit >= FIT_RUN) { taking = false; long = 0 } }
    // the ones the budget left go first next frame, then the ones that just rendered, then any asked for meanwhile
    queue = [...new Set([...jobs.slice(i), ...again, ...queue])].filter(j => slots.get(j)?.queued)
    last = queue.length ? start : -1
    wake()
  }

  return {
    request(job) {
      const s = slotOf(job)
      s.parked = false
      if (s.queued) return
      s.queued = true; queue.push(job); wake()
    },
    cancel(job) {
      const s = slots.get(job)
      if (!s) return
      s.queued = false; s.parked = false; s.drawn = false; s.cost = 0
      queue = queue.filter(j => j !== job)
    },
    shown(job) {
      const s = slots.get(job)
      if (job.visible && s?.parked) this.request(job)
    },
    pending: () => queue.filter(j => slots.get(j)?.queued).length,
    turns: () => taking,
  }
}
