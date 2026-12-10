/**
 * Pin the wall clock for headless runs: `new Date()` / `Date.now()` return a fixed local time,
 * so clock cards (`timeNow()` in henry.ts) hash the same on every machine and every minute.
 * Built from local components, so `getHours()` etc. agree in every time zone. `getTimezoneOffset()`
 * reads 0, so a card that turns the local time into UTC that way (the watch faces' world clock, moon
 * and sun) sees the same instant everywhere too.
 */
export function freezeWallClock(year = 2026, month = 0, day = 1, hours = 9, minutes = 41, seconds = 0) {
  const Real = Date, fixed = new Real(year, month, day, hours, minutes, seconds).getTime()
  class FrozenDate extends Real {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(fixed)
      else super(...(args as [string | number | Date]))
    }
    static now() { return fixed }
    getTimezoneOffset() { return 0 }
  }
  globalThis.Date = FrozenDate as DateConstructor
}

/**
 * The same pin for a page, as a script for `Page.addScriptToEvaluateOnNewDocument`: `new Date()`, `Date()` and
 * `Date.now()` give one fixed local time, so a card that reads the wall clock (the pond's hour, a clock face) draws the
 * same frame whenever a probe looks at it. Without it a redraw that lands on the next minute or hour shows new pixels,
 * and a probe that compares frames fails on the time of day (#28: the pond terrarium's dawn dither, the koi's moon).
 * A Proxy rather than a subclass, so `Date()` called without `new` still works and `instanceof Date` holds.
 */
export const pinnedClockScript = (year = 2026, month = 0, day = 1, hours = 9, minutes = 41) => `(() => {
  const Real = Date, fixed = new Real(${year}, ${month}, ${day}, ${hours}, ${minutes}).getTime()
  globalThis.Date = new Proxy(Real, {
    construct: (D, args, target) => Reflect.construct(D, args.length ? args : [fixed], target),
    apply: () => new Real(fixed).toString(),
    get: (D, key) => key === 'now' ? () => fixed : Reflect.get(D, key),
  })
})()`

/** The goldens' pin as `[year, month, day, hours, minutes]` (`freezeWallClock`'s defaults). */
export const PINNED_CLOCK = [2026, 0, 1, 9, 41] as const

const LOCAL = ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds'] as const

/**
 * Run `f` with `new Date()` and `Date.now()` pinned to `PINNED_CLOCK`, then put the outer `Date` back. Build steps
 * use it where the output must not follow the build's time of day: `widgetIndex` (scripts/widgets/meta.ts) derives
 * every card's facts inside it, so `dist/widgets.json` is the same at every build (#603). Unlike `freezeWallClock`,
 * the pinned `Date` keeps UTC as its local time (local getters and setters, `new Date(y, m, …)`, the `toLocale…`
 * strings, a `getTimezoneOffset()` of 0): the frame is the one a UTC machine draws under `freezeWallClock`, in every
 * time zone. Synchronous only, and Node only: never in the visitor's browser.
 */
export function atPinnedClock<T>(f: () => T): T {
  const Outer = globalThis.Date, fixed = Outer.UTC(...PINNED_CLOCK)
  class Pinned extends Outer {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(fixed)
      else if (args.length > 1) super(Outer.UTC(...(args as [number, number])))
      else super(args[0] as string | number | Date)
    }
    static now() { return fixed }
    getTimezoneOffset() { return 0 }
    toLocaleString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleString(l, { timeZone: 'UTC', ...o }) }
    toLocaleDateString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleDateString(l, { timeZone: 'UTC', ...o }) }
    toLocaleTimeString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleTimeString(l, { timeZone: 'UTC', ...o }) }
  }
  const proto = Pinned.prototype as unknown as Record<string, unknown>, real = Outer.prototype as unknown as Record<string, unknown>
  for (const k of LOCAL) { proto[`get${k}`] = real[`getUTC${k}`]; if (k !== 'Day') proto[`set${k}`] = real[`setUTC${k}`] }
  globalThis.Date = Pinned as DateConstructor
  try { return f() } finally { globalThis.Date = Outer }
}

/**
 * Two samples a Node check compares, both taken under `atPinnedClock`. A card that reads the wall clock (LCD,
 * TELETEXT, the clock faces) drew two different frames when a second ticked over between the samples, and the check
 * failed on the time of day (#638, #642). `scripts/site/clock-pin.ts` flags a board loop that samples a card twice
 * without this or `atPinnedClock`.
 */
export const pinnedPair = <A, B>(a: () => A, b: () => B): [A, B] => atPinnedClock(() => [a(), b()])
