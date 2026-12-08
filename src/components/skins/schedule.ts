/**
 * One animation-frame loop for every display stage on the page (#583), instead of one loop per card.
 * Each frame it renders the stages that asked for a frame, oldest first, and stops once the next render would take
 * the frame past `budgetMs` (counted from the frame's start, so the clock's card draws count too). At least one stage
 * renders per frame, and the ones left over go first next frame, so none starves. A stage's own time keeps running,
 * so a stage that waits a frame draws the right moment (the CRT's afterglow decays by the real gap).
 * A stage scrolled out of view (`visible` false) is parked after its first render and asks again when it comes back.
 * With a fast canvas every stage still renders every frame; a slow one (software raster) keeps the page at its frame
 * rate and lets the stages take turns, where it used to drop page frames for all of them.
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
}
export interface SchedulerOptions {
  raf?: (cb: (time: number) => void) => number
  now?: () => number
  /** ms of a frame the stages may fill, counted from the frame's start; the first render of a frame always runs. */
  budgetMs?: number
}

/** A display frame may use about half of a 60 Hz frame: the rest is the clock's cards, style, paint and compositing. */
export const STAGE_BUDGET_MS = 8

interface Slot { cost: number; drawn: boolean; parked: boolean; queued: boolean }

export function createStageScheduler(o: SchedulerOptions = {}): StageScheduler {
  const raf = o.raf ?? (cb => requestAnimationFrame(cb)), now = o.now ?? (() => performance.now()), budget = o.budgetMs ?? STAGE_BUDGET_MS
  const slots = new WeakMap<StageJob, Slot>()
  let queue: StageJob[] = [], handle = 0, avg = 0 // avg: ms of a render on this page, the guess for a stage not yet drawn
  const slotOf = (job: StageJob): Slot => { let s = slots.get(job); if (!s) slots.set(job, s = { cost: 0, drawn: false, parked: false, queued: false }); return s }
  const wake = () => { if (!handle && queue.length) handle = raf(flush) }

  function flush(time: number) {
    handle = 0
    // the frame's start: the rAF timestamp, unless it is in the future or stale (another time base, a long task before)
    const t = now(), start = time <= t && t - time < 100 ? time : t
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
    // the ones the budget left go first next frame, then the ones that just rendered, then any asked for meanwhile
    queue = [...new Set([...jobs.slice(i), ...again, ...queue])].filter(j => slots.get(j)?.queued)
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
  }
}
