/**
 * Metadata for every widget (docs/SHARE-PLAN.md §3), in two layers so nothing is typed twice or drifts:
 * - **authored** (`cardBlurbs` below): one plain line and a few topic tags per card, keyed by slug;
 * - **derived** (`deriveWidgetMeta`): read off the preset itself (grid, animation, controls, layers, dots,
 *   renderer) plus its uid (`src/widgets/ids.json`), board and golden hash.
 * Pure and DOM-free: the widget page derives one card in the browser, `scripts/widgets/meta.ts` derives all
 * of them at build time (`dist/widgets.json`, the prebuilt `/widget/<slug>/` pages). Its own chunk: the first
 * load never pulls it in. `scripts/verify.ts` checks every widget has a blurb and derives cleanly.
 * The derived frame follows the wall clock: in the browser it is the minute the page opened, while the build derives
 * at the goldens' pinned clock (`atPinnedClock` in scripts/lib/freeze.ts), so `dist/widgets.json` is the same at every
 * build (#603). The part that needs a full draw and sample (`sampleWidget`: dots, layers, renderer, the words drawn on
 * the card) is the slow part. Postbuild writes it into each prebuilt card page, and the page passes it back in
 * (`parseSampledFacts`) instead of drawing the card a second time on a cold load (#651).
 *
 * Adding a card: add `'<slug>': ['<one line>', '<tag> <tag>']` to `cardBlurbs` (tags space-separated, lowercase).
 */
import type { Control, ThemeTokens } from '../engine'
import { sampleLayers } from '../engine/sampler/gridSampler'
import type { WidgetPreset } from './types'
import { defaultFrame, drawnFacts, factsGrid, type DrawnFacts } from './drawnFacts'
import { shortPath, widgetPath } from '../site/routes'

/** Everything known about one widget. `scope` is '' for the site's own widgets (orgs / workspaces later). */
export interface WidgetMeta {
  uid: string
  slug: string
  scope: string
  /** Display name (`preset.name`) and the label drawn on the card, when it says something else. */
  name: string
  label?: string
  /** The board it lives on (the first, if several), and every board that shows it. */
  board: string
  boards: string[]
  /** The preset's drawing family (`text`, `polar`, `chart`, …). */
  group: WidgetPreset['group']
  blurb: string
  tags: string[]
  /** Search words: the tags, plus words drawn on the card. */
  keywords: string[]
  /** Canonical path (`/widget/<slug>/`) and short link (`/<uid>`). */
  url: string
  short: string
  grid: { cols: number; rows: number; pitch: number }
  animated: boolean
  /** Reads the wall clock (re-sampled each minute). */
  clock: boolean
  /** Shows real data from a feed (`liveData`; the red header dot alone doesn't count). */
  live: boolean
  interactive: boolean
  /** Control kinds, each once (`slider`, `toggle`, …). */
  controls: Control['kind'][]
  /** What a visitor does to it (the card strip's grey verb): TAP, DRAG, HOLD, SCRATCH, SOUND, CAMERA. */
  hint?: string
  /** Live media the card can ask for. */
  media?: 'camera' | 'mic'
  /** Visible dots in the default frame (t = 0, defaults; the build reads it at the pinned wall clock). */
  dots: number
  /** Layers in the default frame, and their kinds (`text`, `ir`, a layout generator, `lattice`, `sites`, `gpu`, `field`). */
  layerCount: number
  layers: string[]
  /** Some layer is a Field IR program. */
  ir: boolean
  /** The renderer the app picks for it (DotCanvas rule: GPU layers → webgl; animated or > 2000 dots → canvas; else svg). */
  renderer: 'svg' | 'canvas' | 'webgl'
  /** Its golden hash at t = 0 (`goldens/<board>.json`): changes exactly when its pixels do. */
  version?: string
  /** Old slugs that still open it (`cardAliases`). */
  aliases: string[]
}

/** The card strip's hint verb (same rule as `DotWidget`): what a visitor can do to the card, read off its controls. */
export function hintVerb(p: Pick<WidgetPreset, 'media'>, cs: readonly Control[]): string {
  const has = (re: RegExp) => cs.some(c => re.test(c.key) || re.test(c.label))
  return p.media === 'camera' || has(/^(cam|hand)$|camera/i) ? 'CAMERA' : has(/scratch/i) ? 'SCRATCH' : has(/^hold/i) ? 'HOLD'
    : has(/^(mic|sound|audio)$/i) ? 'SOUND' : cs.some(c => /slider|knob|crank|xy/.test(c.kind)) || has(/^(grab|stir|throw|drag)/i) ? 'DRAG' : 'TAP'
}

/** The card page's "what it does" chips, each once (a camera card's hint is CAMERA too). The page, its static rail and its
 * crawlable block (scripts/site/) all show these. */
export function cardChips(m: Partial<Pick<WidgetMeta, 'animated' | 'live' | 'clock'>> & { hint?: string; media?: string }): string[] {
  return [...new Set([m.hint, m.animated && 'ANIMATED', m.live && 'LIVE DATA', m.media === 'camera' && 'CAMERA', m.media === 'mic' && 'MICROPHONE', m.clock && 'CLOCK'].filter((c): c is string => !!c))]
}

export interface WidgetFacts { uid: string; board: string; boards?: string[]; version?: string; aliases?: string[]; scope?: string }

/** The half of a widget's metadata that takes a full draw and sample of its default frame (#651). */
export type SampledFacts = Pick<WidgetMeta, 'dots' | 'layerCount' | 'layers' | 'ir' | 'renderer' | 'keywords'>

const tagsOf = (p: WidgetPreset) => (cardBlurbs[p.id]?.[1] ?? '').split(/\s+/).filter(Boolean)

/** Draw and sample a widget's default frame (t = 0, its defaults) and read off what `WidgetMeta` needs from it. */
export function sampleWidget(p: WidgetPreset, theme: ThemeTokens): SampledFacts {
  // the default frame at t = 0, as a pure draw (it moves no card state: the widget page shows the live card beside it)
  const grid = factsGrid(p, theme), layers = defaultFrame(p, grid)
  let dots = 0
  try { for (const d of sampleLayers(layers, grid, p.style, theme)) if (d.opacity > 0 && d.r > 0) dots++ } catch { /* a card that cannot draw headless still gets metadata */ }
  return factsOf(p, drawnFacts(layers, dots))
}

/** `SampledFacts` from what the default frame showed (./drawnFacts.ts): its tags and the renderer rule added. */
export function factsOf(p: WidgetPreset, d: DrawnFacts): SampledFacts {
  const renderer = d.gpu ? 'webgl' as const : p.animated || d.dots > 2000 ? 'canvas' as const : 'svg' as const
  return { dots: d.dots, layerCount: d.layerCount, layers: d.layers, ir: d.layers.includes('ir'), renderer, keywords: [...new Set([...tagsOf(p), ...d.words])] }
}

const RENDERERS: readonly string[] = ['svg', 'canvas', 'webgl']
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')
/** `SampledFacts` from the JSON a prebuilt card page carries, or undefined when it is missing or not that shape. */
export function parseSampledFacts(json: string | null | undefined): SampledFacts | undefined {
  if (!json) return undefined
  let v: Partial<Record<keyof SampledFacts, unknown>>
  try { v = JSON.parse(json) } catch { return undefined }
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0
  if (!v || typeof v !== 'object' || Array.isArray(v) || !count(v.dots) || !count(v.layerCount) || !strings(v.layers) || typeof v.ir !== 'boolean'
    || !RENDERERS.includes(v.renderer as string) || !strings(v.keywords)) return undefined
  return { dots: v.dots, layerCount: v.layerCount, layers: v.layers, ir: v.ir, renderer: v.renderer as SampledFacts['renderer'], keywords: v.keywords }
}

/**
 * A widget's full metadata: the authored `cardBlurbs` entry, what the preset says about itself, and `facts` (uid, board,
 * golden). `sampled` skips the draw: the facts a prebuilt card page carries for this card (#651).
 */
export function deriveWidgetMeta(p: WidgetPreset, facts: WidgetFacts, theme: ThemeTokens, sampled: SampledFacts = sampleWidget(p, theme)): WidgetMeta {
  const blurb = cardBlurbs[p.id]?.[0] ?? '', tags = tagsOf(p)
  const pitch = p.grid.pitch ?? theme.gridPx, controls = p.controls ?? []
  const animated = !!p.animated, scope = facts.scope ?? ''
  const media = p.media === 'camera' ? 'camera' as const : controls.some(c => /^mic$/i.test(c.key)) ? 'mic' as const : undefined
  const label = p.label?.replace(/\s+/g, ' ').trim()
  return {
    uid: facts.uid, slug: p.id, scope, name: p.name, ...(label && label.toLowerCase() !== p.name.toLowerCase() && { label }),
    board: facts.board, boards: facts.boards ?? [facts.board], group: p.group,
    blurb, tags, keywords: sampled.keywords,
    url: widgetPath(p.id, scope), short: shortPath(facts.uid),
    grid: { cols: p.grid.cols, rows: p.grid.rows, pitch },
    animated, clock: !!p.clock, live: !!p.liveData, interactive: controls.length > 0,
    controls: [...new Set(controls.map(c => c.kind))], ...(controls.length && { hint: hintVerb(p, controls) }), ...(media && { media }),
    dots: sampled.dots, layerCount: sampled.layerCount, layers: sampled.layers, ir: sampled.ir, renderer: sampled.renderer,
    ...(facts.version && { version: facts.version }), aliases: facts.aliases ?? [],
  }
}

/** The authored half: `[one plain line, 'space separated tags']` per slug. */
export const cardBlurbs: Readonly<Record<string, readonly [blurb: string, tags: string]>> = {
  // henry: the OLED micro UI
  'home-clock': ['A home screen: the time on split-flap dots, the date and the battery.', 'clock time home'],
  'music': ['Now playing, with the album art as a halftone photo and a progress bar.', 'music audio photo'],
  'timer': ['A timer: the time left in big digits inside a ring of dots.', 'timer time ring'],
  'weather': ['Tokyo weather: a cloud icon, the high and the low.', 'weather icon'],
  'fitness': ['Daily move goal as a ring, with the week underneath.', 'fitness health ring'],
  'messages': ['Two chat messages with avatars, the newest one arriving.', 'messages chat phone'],
  'camera': ['A camera viewfinder with a blinking REC light.', 'camera phone'],
  'settings': ['A settings list: Wi-Fi, Bluetooth, brightness and sound.', 'settings phone ui'],
  'system': ['CPU usage as a bar chart, with the device name and version.', 'system chart device'],
  // deerflow12: the AIoT dashboard
  'agent-status': ['An AI agent thinking: its steps, tools and memory use.', 'ai agent dashboard'],
  'codex-tokens': ['Tokens and requests for Claude and Codex, with a usage chart.', 'ai tokens chart dashboard'],
  'device-overview': ['128 IoT devices: online and offline shares on a ring, and open alerts.', 'iot devices ring dashboard'],
  'tesla-status': ['A parked car: battery, range and an outline of the car.', 'car battery ev dashboard'],
  'pharma-track': ['A drug compound in phase II, with its trial steps and progress.', 'health science progress dashboard'],
  'medical-monitor': ['Heart rate, oxygen and temperature, with an ECG trace that sweeps like a bedside monitor.', 'health medical ecg chart'],
  'bio-sensor': ['A plant sensor: soil moisture and light on gauges.', 'iot sensor plant gauge'],
  'word-play': ['A fill-in-the-blank word game with a score and a streak.', 'game words'],
  'retail-analytics': ['Live store visitors and sales on a line chart that takes a new point every few seconds.', 'retail chart dashboard'],
  'entertainment': ['A record spinning, with a speaker and prev, play and next buttons.', 'entertainment ring animated'],
  'game-zone': ['An arcade game playing itself, with the score counting up.', 'game arcade animated'],
  'vision-ai': ['A camera that finds objects, with boxes and a confidence score.', 'ai vision camera'],
  // mosaic: the command centre
  'thermal-monitor': ['A thermal camera frame with the minimum, centre and maximum temperatures.', 'thermal camera photo sensor'],
  'ev-charge': ['An electric car charging: percent, power, time left and range.', 'ev car battery charge'],
  'codex-usage': ['Tokens left today and an hourly usage chart.', 'ai tokens chart'],
  'fitness-rings': ['Three activity rings: calories, move and training, with the week.', 'fitness health ring'],
  'henry-sleep': ['Last night’s sleep: total hours and time in each stage.', 'sleep health chart'],
  'mini-game': ['A tiny space shooter playing itself on the dot grid.', 'game arcade animated'],
  'ai-assistant': ['A voice assistant greeting, with suggested prompts to pick from.', 'ai assistant chat'],
  'vision-camera': ['A camera scene with the objects it recognised: mug, plant, laptop, notebook.', 'ai vision camera'],
  'deerflow-agent': ['A running agent: task progress, CPU, memory, network and temperature.', 'ai agent system'],
  'xray-belt': ['Bags ride through an airport X-ray scanner. Hold to stop the belt, drag to move it, tap a flagged item to clear it.', 'xray x-ray airport security baggage scanner belt animated control'],
  // henry3: a personal day
  'boarding-pass': ['A boarding pass: seat 14A, San Francisco to London.', 'travel flight ticket'],
  'sunburst': ['Day 3 of 7 as a sunburst of rays.', 'progress ring calendar'],
  'power-ring': ['Power draw on a ring of dots: 247 W, the red arc its share of 800 W.', 'power energy ring'],
  'midnight-circuit': ['A track playing late at night: its waveform, the playhead and the time.', 'focus chart animated'],
  'silhouette': ['A portrait silhouette in halftone dots.', 'photo portrait halftone'],
  'inhale': ['A breathing guide: the ring grows as you breathe in and shrinks as you breathe out.', 'breathing health animated'],
  'good-morning': ['A morning greeting with how long you slept.', 'morning sleep greeting'],
  'cardiology': ['A clinic queue ticket: your number and how many are ahead.', 'health queue ticket'],
  'listening': ['An assistant listening, its voice wave moving.', 'ai voice audio animated'],
  // metro
  'metro': ['Minutes to the next metro train.', 'transit train time'],
  'oxygen': ['Indoor oxygen level, with a ring filled to 98%.', 'air sensor gauge'],
  'home-quiet': ['Home in quiet mode, drawn as a house icon.', 'home icon'],
  'final-lap': ['A race lap trace with the final lap marked.', 'race sport chart'],
  'newswire': ['A news card that runs its headlines in big type, a new one every few seconds.', 'news text live'],
  'deerflow-stars': ['80K stars, drawn as a pair of antlers.', 'stars scatter brand'],
  'cody': ['Cody the reindeer, who wants coffee.', 'mascot icon character'],
  'tatooine': ['A binary sunset over the desert, in halftone.', 'photo film sunset'],
  'afterlight': ['A film poster: “A film by Henry Li”.', 'photo film poster'],
  // ride: a phone-like system
  'ride': ['Speed and power draw on a ride.', 'ride transit phone'],
  'henry-bear': ['A bear mascot saying it is listening.', 'mascot icon assistant'],
  'design-review': ['A calendar card: design review on Thursday the 20th.', 'calendar event phone'],
  'memo': ['A voice memo: “Ship the idea”.', 'memo notes phone'],
  'wiki': ['A personal wiki page asking “Why now?”.', 'notes wiki chart'],
  'system-menu': ['A system menu: display, sound, network and about.', 'settings menu phone'],
  'last-password': ['A password vault with 24 items, behind a dial.', 'security password ring'],
  'notifications': ['Three new notifications, stacked.', 'notifications phone'],
  'apps': ['A home screen grid of app icons.', 'apps icon phone'],
  // audio
  'audio-levels': ['Speaker and microphone levels on round meters.', 'audio meter animated'],
  'vibe-pad': ['A 4 × 4 pad of command icons: play, undo, the terminal, code.', 'audio pad music'],
  'midi': ['A MIDI controller: the chord, eight step dots and three faders.', 'midi music audio'],
  'recorder': ['A voice recorder: the time, the waveform and the line it caught.', 'audio recorder animated'],
  'radio': ['A two-way radio on channel 07: hold the ring to talk.', 'radio audio ring'],
  'interpreter': ['A live interpreter: speech in, translated text out.', 'ai voice translate live'],
  'level-03': ['A game level drawn in scattered dots.', 'game level scatter'],
  'shopping': ['A shopping list: milk in the basket, coffee next, two left.', 'shopping retail'],
  // departures: a live transit board
  'departures': ['A split-flap departures board, flipping letter by letter.', 'transit train splitflap live'],
  'station-clock': ['A station clock, its second hand sweeping.', 'clock time transit live'],
  'platform': ['The next train from platform 3: Harbour, on time.', 'transit train splitflap live'],
  'next-train': ['Minutes until the next train to Harbour, counting down.', 'transit train time live'],
  'line-map': ['A line map with the train moving between stations.', 'transit map live'],
  'service': ['Service status for four lines: on time or delayed.', 'transit status live'],
  'lift': ['A ten-floor building in section and its floor indicator. Tap a floor to call the lift, tap the car to send it.', 'lift elevator building floor indicator transit animated control'],
  // instrument: a playable synth
  'inst-cutoff': ['A filter cutoff knob for the synth. Turn it and hear the sound change.', 'synth knob music control'],
  'inst-resonance': ['A resonance knob for the synth filter.', 'synth knob music control'],
  'inst-level': ['Output level meters, left and right, with a gain control.', 'synth meter music control'],
  'inst-attack': ['The attack time of each note, on a knob.', 'synth knob music control'],
  'inst-release': ['The release time of each note, on a knob.', 'synth knob music control'],
  'inst-xy': ['An XY pad: drag the dot to bend two sounds at once.', 'synth pad music control'],
  'inst-transport': ['Play, tempo and sound on/off for the synth.', 'synth tempo music control'],
  'inst-sequencer': ['A sixteen-step sequencer: tap steps to program the beat.', 'synth sequencer music control'],
  'inst-crank': ['Turn the crank to scrub through the loop. It counts the ticks.', 'crank control music'],
  // ir: Field IR programs
  'ir-ripple': ['Ripples written as a tiny Field IR program.', 'ir program animated'],
  'ir-dial': ['A dial written in Field IR, driven by one data value you can drag.', 'ir program dial control'],
  // cinema: the Afterlight cycle
  'cinema-signal': ['Sci-fi: someone answered the signal.', 'film scifi animated photo'],
  'cinema-sundown': ['Western: the last light in the west.', 'film western animated photo'],
  'cinema-upstairs': ['Horror: someone left the light on upstairs.', 'film horror animated photo'],
  'cinema-witness': ['Documentary: she saw the fire.', 'film documentary animated photo'],
  'cinema-exit-14': ['Thriller: a highway exit at night. Don’t look back.', 'film thriller animated photo'],
  'cinema-keeper': ['Drama: a lighthouse keeper who kept it burning.', 'film drama animated photo'],
  'cinema-encore': ['Musical: one more song under the spotlight.', 'film musical animated photo'],
  // light: the raster light stack
  'light-torch': ['Drag a torch across a relief and watch the dots light up.', 'light torch control'],
  'light-orb': ['A gloss ball lit by the sun of the current hour, with its shadow under it.', 'light orb clock'],
  'light-on-air': ['An ON AIR studio sign, glowing.', 'light sign animated'],
  'light-gloss': ['A glossy surface with a sharp highlight.', 'light material clock'],
  'light-emissive': ['A surface that gives off its own light, with bloom.', 'light material'],
  'light-metal': ['Metal reflecting its surroundings.', 'light material clock'],
  'light-fabric': ['Fabric shaded with an ordered dither.', 'light material clock'],
  'light-sector': ['A lighthouse beam sweeps sea mist over a red sector. Steer the boat into the red, tap the lamp to change the flash.', 'light lighthouse beam mist sea boat night keyboard control animated'],
  // levels: HIVE
  'lv-title': ['HIVE’s title screen: push start.', 'game title animated'],
  'lv-corridor': ['HIVE level 01: a corridor of enemies.', 'game level animated'],
  'lv-vault': ['HIVE level 02: the vault.', 'game level animated'],
  'lv-surface': ['HIVE level 04: the surface. Level 03 sits on the AUDIO board.', 'game level animated'],
  'lv-warren': ['HIVE level 05: the warren.', 'game level animated'],
  'lv-void': ['HIVE level 06: the void, 0.4 light years from the hive.', 'game level animated'],
  'lv-queen': ['HIVE level 07: the queen, the final boss.', 'game boss animated'],
  'lv-over': ['Game over, with a continue countdown.', 'game animated'],
  'lv-scores': ['The HIVE high-score table.', 'game scores animated'],
  'lv-crest': ['CREST, a hill-driving game: hold the right half for gas, the left to brake, and keep the rover on its wheels.', 'game driving physics animated'],
  'lv-lock': ['LOCK-ON, a pilot’s eye over a city. Steer the sight, hold on a drone until the brackets lock, then let go to fire.', 'game hud targeting drone city halftone keyboard control animated'],
  // levels (#653): two one-button games on their cards, an attract loop until the first press
  'lv-stack': ['STACK, a tower game. Tap to drop the sliding red row; what hangs past the row below breaks off and falls.', 'game stack tower one button timing keyboard control animated'],
  'lv-lander': ['LANDER, a descent onto a crater plain. Tap to fire the engine and touch down on the pad slower than 14.', 'game lander moon gravity fuel one button keyboard control animated'],
  // heartbeat: agent presence
  'hb-thinking': ['An AI agent thinking about its next step.', 'ai agent status animated'],
  'hb-tool-running': ['An AI agent running a tool: pnpm test.', 'ai agent status animated'],
  'hb-awaiting-approval': ['An AI agent waiting for you to approve an edit.', 'ai agent status animated'],
  'hb-error': ['An AI agent hit an error: exit code 1.', 'ai agent status animated'],
  'hb-done': ['An AI agent finished: 12 files changed.', 'ai agent status animated'],
  'hb-agent': ['All five agent states in one card. Tap through them.', 'ai agent status control'],
  // sim: living fields
  'sim-rd': ['Reaction-diffusion: spots and stripes growing on their own.', 'sim pattern animated'],
  'sim-sand': ['An hourglass of falling sand. Red marks the grains in the air.', 'sim sand animated'],
  'sim-life': ['Conway’s Game of Life, generation by generation.', 'sim life animated'],
  // lock: lock screens
  'lock-hourglass': ['An hourglass whose sand runs down.', 'lock time animated'],
  'lock-longpress': ['Hold to unlock: the ring fills while you press.', 'lock unlock control'],
  'lock-notify': ['A lock screen with two new notifications.', 'lock notifications animated'],
  'lock-idle': ['An idle lock screen of drifting dots.', 'lock idle animated'],
  // live: real data
  'live-weather': ['The weather now and later today from Open-Meteo, for Tokyo or the place in the link.', 'weather live data'],
  'live-now-playing': ['A now-playing feed with a progress bar.', 'music live data'],
  'live-contribs': ['GitHub contributions for the last year, with your streak.', 'github live data'],
  'live-aurora': ['Aurora over snowy peaks and a still lake, from the live Kp index. Drag or tap to pick a time in the last three days.', 'aurora northern lights kp space weather noaa live data halftone night'],
  // mirror: camera halftone
  'mirror-camera': ['Your camera as halftone dots. Video stays on your device.', 'camera halftone live'],
  'mirror-shadow': ['Your shadow as a puppet of dots. Video stays on your device.', 'camera shadow live'],
  'mirror-conduct': ['Hand mode: wave or pinch in front of the camera to drive the cards.', 'camera hand control'],
  // XL pond senses (#22): the koi pond stirred by your camera and microphone
  'mirror-pond': ['The koi pond, stirred by your hand on camera and by a clap on the mic. Video and sound stay on your device.', 'camera microphone hand pond koi ripples optical flow live control'],
  // gpu: half a million dots
  'gpu-plasma': ['A plasma of half a million dots, evaluated on the GPU.', 'gpu plasma animated'],
  'gpu-starfield': ['A starfield flying past, on the GPU.', 'gpu stars animated'],
  // surfaces: one field, three surfaces
  'surface-browser': ['The shared field as a browser draws it: 144 × 144 dots.', 'surface display animated'],
  'surface-glyph': ['The same field on a 25 × 25 glyph matrix.', 'surface display animated'],
  'surface-flipdisc': ['The same field on a flip-disc panel, disc by disc.', 'surface flipdisc animated'],
  // components: primitives
  'ui-toggle': ['A toggle switch. Tap it.', 'ui toggle control'],
  'ui-pill': ['Pill buttons: an action and a destructive one.', 'ui button'],
  'ui-slider': ['Two sliders to drag.', 'ui slider control'],
  'ui-icon-button': ['Icon buttons drawn in dots.', 'ui button icon'],
  'ui-status-dot': ['Status dots: online, away, busy.', 'ui status'],
  'ui-segmented': ['A segmented control: low, mid, high.', 'ui segmented control'],
  'ui-stepped-slider': ['A slider that snaps to steps.', 'ui slider control'],
  'ui-knob': ['A knob to turn.', 'ui knob control'],
  'ui-stepper': ['A plus and minus stepper for the number of guests.', 'ui stepper control'],
  'ui-check': ['Checkboxes and radio buttons.', 'ui checkbox control'],
  'ui-tabs': ['Tabs: day, week, year.', 'ui tabs control'],
  'ui-progress': ['A progress bar and a sync status.', 'ui progress control'],
  'ui-loaders': ['Three loaders: spin, bounce and pulse.', 'ui loader animated'],
  'ui-keypad': ['A phone keypad. Press the keys.', 'ui keypad control'],
  'ui-text-field': ['A text field with a blinking cursor and a character count.', 'ui input control'],
  'ui-chips': ['Filter chips to switch on and off.', 'ui chips control'],
  'ui-toast': ['Toast notifications you can dismiss.', 'ui toast control'],
  'ui-range': ['A range slider with two thumbs for a price filter.', 'ui slider range control'],
  'ui-select': ['A select menu that opens a list of speed units.', 'ui select menu control'],
  'ui-date': ['A date picker with a month grid.', 'ui date calendar control'],
  // type: variable dot type
  'type-axes': ['A variable dot typeface: change weight, width and roundness.', 'type font control'],
  'type-morph': ['One word morphing into another.', 'type morph animated'],
  'type-marquee': ['A scrolling marquee, a quarter of a dot per step.', 'type marquee animated'],
  'type-kinetic': ['Kinetic type: wave, bounce and breathe.', 'type kinetic animated'],
  'type-flight': ['Letters flying from one word to the next.', 'type animated'],
  'type-anything': ['Type your own words onto the dot matrix.', 'type input animated'],
  // physics: dots you can touch
  'phys-splash': ['Splash a word into fluid with your pointer.', 'physics fluid control'],
  'phys-ink': ['Stir ink in water.', 'physics fluid control'],
  'phys-flag': ['A cloth flag in the wind. Grab it.', 'physics cloth control'],
  'phys-jelly': ['A jelly that wobbles when you poke it.', 'physics jelly control'],
  'phys-pit': ['A pit of dots to throw around.', 'physics particles control'],
  'phys-tunnel': ['Smoke lines flow past a wing. Tilt it past the stall and the top flow tears off into eddies.', 'physics flow smoke wing stall control animated'],
  // scope: the instrument as signal
  'scope-wave': ['An oscilloscope trace of the synth’s sound.', 'audio scope chart animated'],
  'scope-spectrum': ['A spectrum analyser from 40 Hz to 16 kHz.', 'audio spectrum chart animated'],
  'scope-mic': ['Your microphone as a live waveform. Tap to listen.', 'audio microphone live'],
  // heal: the mirror that heals
  'heal-mirror': ['Scratch the dots with your cursor and watch them grow back.', 'heal nca control'],
  'heal-xray': ['The hidden state that lets the dots regrow, shown as channels.', 'heal nca animated'],
  'algo-stipple': ['A moon drawn by 2,400 dots that settle into place by weighted Voronoi relaxation.', 'algorithm stipple voronoi animated'],
  'algo-attractor': ['A Clifford strange attractor as a density of dots, its parameters slowly drifting.', 'algorithm attractor chaos animated'],
  'algo-collapse': ['Wave Function Collapse solving a new knot of tiles every loop.', 'algorithm wfc tiles animated'],
  'algo-aggregate': ['Frost grown one grain at a time by diffusion-limited aggregation.', 'algorithm dla fractal animated'],
  'mat-ice': ['A frost fern growing on a window; breathe on it to melt it.', 'material ice algorithm animated control'],
  'mat-frost': ['A frost window with one snowflake a day, grown cell by cell on a hex lattice.', 'material ice algorithm animated'],
  'mat-kintsugi': ['A glazed plate that breaks where you tap it and mends along its cracks, one seam at a time.', 'material ceramic algorithm animated control'],
  'mat-fold': ['A sheet of paper folds crease by crease into a glider, then opens flat again.', 'material paper origami algorithm animated'],
  'mat-ferro': ['A dish of black ferrofluid grows a crown of spikes over a magnet. Hold to switch the magnet on and drag it round.', 'material liquid magnet physics animated control keyboard'],
  'pond-koi': ['Six koi in a pond of glyph tiles: tap to feed them, hold still to lure them.', 'life koi water creature control animated'],
  'pond-jelly': ['Three moon jellies pulse, coast and trail their tentacles; tap and they all pulse.', 'life jellyfish rope creature control animated'],
  'pond-slime': ['Slime mould agents find the shortest network between food; tap to add or take away food.', 'life physarum agents network control animated'],
  'pond-fireflies': ['Fireflies fall into step flash by flash; tap to set off a new wave.', 'life fireflies sync oscillators control animated'],
  'pond-murmur': ['A murmuration of 400 starlings, each watching its seven nearest; the falcon is you.', 'life boids flocking murmuration control animated'],
  'pond-terrarium': ['A creeper grows toward the sun as ants lay trails to crumbs; tap to drop a crumb.', 'life ants growth colonisation control animated'],
  'pond-marble': ['Suminagashi: the day\'s ink is combed by the koi swimming under it; tap to drop ink, drag to comb it.', 'life marbling ink suminagashi koi control animated'],
  'pond-plankton': ['Every dot is a particle; clumps pull themselves into creatures (Particle Lenia). Tap one to burst it, watch it re-form.', 'life lenia particles creature control animated'],
  'pond-waterfall': ['A pixel-art waterfall in 8 frames: streaks slide down at three speeds, the foam rolls and rings cross the pool.', 'water waterfall pixel art loop foam rocks animated'],
  'pond-maple': ['Koi Beneath the Maple, pixel for pixel in its own colours: three koi swim, their shadows on the stones.', 'water koi maple pixel art colour pond animated'],
  'pond-maple-mono': ['Koi Beneath the Maple in greys, with only the koi\'s red and the maple in the accent.', 'water koi maple pixel art grey pond animated'],
  'pond-turing': ['A fish whose spots split in two as it grows (Turing reaction-diffusion). Tap a spot to scratch it off.', 'life turing reaction-diffusion pattern creature control animated'],
  'pond-flow': ['Two pairs of soft creatures drift, fuse and split, and the loop never loses mass (Flow-Lenia). Tap to drop in more.', 'life lenia flow mass conservation creature control animated'],
  'sq-stack': ['A falling-blocks game played by a greedy AI, each settled piece fused into one joined block.', 'squares join stack blocks game animated'],
  'sq-quads': ['A portrait found by splitting the worst square into four until 1,201 squares remain (after Fogleman’s Quads).', 'squares join quadtree portrait animated'],
  'sq-gameboy': ['A four-shade LCD in spaced squares: the time, the date and a walker over a parallax strip.', 'squares lcd clock pixel animated'],
  'sq-teletext': ['A teletext page in square cells: sextant graphics that fuse where they touch, a weather map, the seconds in red.', 'squares teletext sextant mosaic clock animated'],
  'sq-lines': ['A portrait drawn as 36 lines whose thickness is the tone, over a spectrum of the scanned line.', 'squares lines halftone portrait bars animated'],
  'sq-schotter': ['Nees’ Schotter in 264 squares: order at the top, rubble below, each square at one of two angles, beside a Molnár ring.', 'squares schotter generative rotation animated'],
  'sq-blocks': ['Voronoi in squares: Chebyshev and Manhattan distance turn the regions into joined blocks, the newest one red.', 'squares voronoi chebyshev manhattan join animated'],
  'sq-truchet': ['Multi-scale Truchet tiles at three sizes, the colour flipping each level, placed breadth first until one figure emerges.', 'squares truchet tiles pattern animated'],
  'sq-stitch': ['A cross-stitch sampler: the alphabet in X stitches inside a wave-function-collapse border, sewn one stitch at a time.', 'squares cross stitch motif sampler wfc animated'],
  'sq-hat': ['The 2023 hat: one shape that tiles the floor and never repeats. The mirrored hats, about one in eight, are red.', 'squares hat aperiodic tiling einstein animated'],
  'sq-ammann': ['Squares and 45° rhombi from four sets of lines. The floor zooms by 1 + √2 and every tile splits into smaller ones.', 'squares ammann beenker quasicrystal multigrid tiling animated'],
  'sq-arctic': ['Dominoes shuffled into a random diamond, one size at a time. The four corners freeze, and red marks where they stop.', 'squares arctic circle aztec diamond domino shuffling tiling animated'],
  'sq-sandpile': ['The sandpile identity in four shades. A grain lands on every edge, each cell topples once and the picture comes back.', 'squares sandpile abelian identity toppling four shades animated'],
  'sq-ascii': ['A slow plasma typed as ASCII art: ten glyphs ordered by ink, each one made of square dots. The red block is the cursor.', 'squares ascii glyph tiles terminal text plasma animated'],
  'fr-julia': ['A Julia set as its c walks the edge of the Mandelbrot set, shown in the corner with c in red.', 'fractal julia mandelbrot smooth animated'],
  'fr-trap': ['A Julia plane shaded by orbit traps: pearls from a point, threads from a line, one probe orbit drawn on top.', 'fractal orbit-trap julia animated'],
  'fr-popcorn': ['Pickover popcorn: three thousand grains in one flow, seen through a round port, one grain riding its loop.', 'fractal popcorn density animated'],
  'fr-flame': ['A chaos game of four twisted maps, 150k hops as a density, the current hop in red.', 'fractal ifs flame chaos-game animated'],
  'fr-icon': ['An eight-fold symmetric icon drawn by one chaotic orbit, the orbit point in red.', 'fractal icon symmetry density animated'],
  'os-tunnel': ['A brick tunnel from a 1999 plane deformation, flown through at speed; one red brick comes at you from the dark.', 'oldschool demo tunnel deformation animated'],
  'os-bloom': ['A five-petal flower tunnel whose outlines breathe in and out as the texture scrolls along its depth.', 'oldschool demo flower deformation animated'],
  'os-floor': ['A grid floor running to the horizon under a banded red sun, the plane drawn by u = x/|y|, v = 1/|y|.', 'oldschool demo floor perspective sun animated'],
  'os-sky': ['Clouds whose octaves drift at their own speeds, lit on the side that faces a red sun.', 'oldschool demo clouds noise sky animated'],
  'os-echo': ['A frame filming itself: each copy turned, shrunk and faded inside the last, fed by a red block on the border.', 'oldschool demo feedback spiral animated'],
  'os-star': ['Three swept arms with bright bands running out along them, turning slowly.', 'oldschool demo star deformation animated'],
  'sc-lathe': ['A vase turned from a 2D profile and hollowed with an onion, red inside, while the sun circles it.', 'scenes 3d sdf revolution onion shadow animated'],
  'sc-twist': ['A six-point star column, extruded and twisted back and forth, with a red ring riding up and down it.', 'scenes 3d sdf twist extrusion shadow animated'],
  'sc-posts': ['A walk through a field of posts at sunrise; the fog thickens with distance and warms toward a low red sun.', 'scenes 3d sdf fog repetition shadow animated'],
  'sc-chain': ['Four links and a red bob swing in front of a wall; the shadow is sharp near the wall and soft further out.', 'scenes 3d sdf elongate soft-shadow animated'],
  // dash: car and EV instruments, one car on the whole board
  'dash-speed': ['A speedometer whose needle eases to its target. Drag the scale to set the speed.', 'dash car dial gauge speed control animated'],
  'dash-power': ['Battery power in kW: drive to the right, regen to the left when the car brakes.', 'dash car ev dial gauge power regen animated'],
  'dash-range': ['Range on an arc tied to the battery. Drag the arc to set the charge and watch the km follow.', 'dash car ev range arc battery control animated'],
  'dash-gear': ['A P R N D gear selector. Tap a gear and the ring glides to it.', 'dash car gear selector segmented control animated'],
  'dash-signals': ['Turn signals and hazards that flash on the shared clock, in step with the rest of the board.', 'dash car turn signal hazard toggle control animated'],
  'dash-battery': ['A battery pack of dot cells. Plug it in to watch it charge, or brake to see regen.', 'dash car ev battery charging slider toggle animated'],
  'dash-nav': ['A nav strip: the next turn, the distance to it and the street name in dot type.', 'dash car nav navigation map animated'],
  'dash-road': ['The road ahead in perspective: lanes moving at your speed, a bend, a stop line, brake lights.', 'dash car road perspective lanes animated'],
  'dash-drive': ['The loop that drives the board: pull away, cruise, signal, brake. Touch any control to take over.', 'dash car drive loop toggle control animated'],
  'kt-flap': ['Twelve split-flap modules flip round the drum to the word. Tap a flap to change the word on every card.', 'kinetic type split-flap editor interactive animated'],
  'kt-melt': ['The word drips into a pool under itself and sets back into letters. The middle letter melts first, in red.', 'kinetic type melt drip animated'],
  'kt-scramble': ['Random glyphs run through each letter and lock in from left to right. The next letter to lock is red.', 'kinetic type scramble decode animated'],
  'kt-wave': ['A travelling wave bends the word column by column, on whole dots. The letter on the highest crest is red.', 'kinetic type wave sine animated'],
  'kt-type': ['The line is backspaced away and typed again at an uneven pace, behind a red caret.', 'kinetic type typewriter caret animated'],
  'kt-magnet': ['A red magnet crosses the word and pulls the dots near it. Hover or drag to hold the magnet yourself.', 'kinetic type magnet pointer interactive animated'],
  'kt-shatter': ['The word blows apart into dust and flies home one letter at a time. The letters in flight are red.', 'kinetic type explode reform animated'],
  'kt-crowd': ['A stadium crowd holds up cards that spell the word. Tap a section for a wave, or wake the late fan in red.', 'kinetic type card stunt crowd stadium stand wave fans interactive animated'],
  'face-calm': ['A calm face that follows your cursor with its eyes and winks when you tap it. Drowsy after dark.', 'face character eyes control animated'],
  'face-curious': ['A curious face that tilts its head to watch you and looks surprised when you tap it.', 'face character eyes control animated'],
  'face-sleepy': ['A sleepy face that yawns now and then and falls asleep at night. A tap wakes it with a jolt.', 'face character sleep control animated'],
  'face-pip': ['Pip, the board\'s little bear mascot: big eyes that follow you, and a laugh when you tap it.', 'face character mascot control animated'],
  'face-grump': ['A grumpy face with a scowl that side-eyes you. Tap it and it turns away in a huff, then peeks back and blushes.', 'face character grumpy control animated'],
  'face-bobble': ['A lopsided bobblehead with a crooked grin. Its head follows you, and a tap sets it wobbling on its spring.', 'face character bobblehead control animated'],
  // charts: the dot charts kit, one card per chart type
  'chart-bar': ['Orders per month as columns of big dots. Hover or tap a month to read it; switch years at the top.', 'chart bar data readout control animated'],
  'chart-line': ['Site visits by the hour on a line of fine dots. The readout snaps to the nearest hour as you move.', 'chart line data readout control animated'],
  'chart-area': ['Rooftop solar output over a day, sunny or cloudy, with the area under the line filled in dots.', 'chart area data readout control animated'],
  'chart-donut': ['Storage use by kind on a ring of big dots. Point at a segment to see its share; it steps out in red.', 'chart donut pie data readout control animated'],
  'chart-heatmap': ['Commits by weekday and hour, the square size showing the count. Drag or tap a cell to read it.', 'chart heatmap grid data readout control animated'],
  'chart-spark': ['Three server gauges as sparklines, read together at the minute you pick.', 'chart sparkline data readout control animated'],
  'chart-candle': ['Twenty trading days of a made-up stock as candles. Pick a day to see its close, high and low.', 'chart candlestick finance data readout control animated'],
  'chart-galton': ['A Galton board: balls bounce through twelve rows of pegs into a bell. Tap to drop, hold to pour, drag to tilt.', 'chart galton probability bell curve histogram physics readout control animated'],
  'chart-sankey': ['A made-up home’s energy for a month as a Sankey chart. Point at a source or a use to light its flows and read its kWh.', 'chart sankey flow energy ribbons kwh solar grid gas data readout control animated'],
  // motion: micro-interactions, one loop per card
  'mo-spinner': ['An arc that stretches as it spins, then closes into a ring with a check. Tap to replay.', 'motion loader spinner progress animated'],
  'mo-bounce': ['Three big dots hop in a wave on gravity arcs, their shadows shrinking as they rise. Tap to replay.', 'motion loader bounce dots animated'],
  'mo-scan': ['A light sweeps a bar of dot columns back and forth, finding one device a pass. Tap to replay.', 'motion loader scan bar animated'],
  'mo-progress': ['An upload in sixteen block dots at an uneven pace. The block filling now is red. Tap to replay.', 'motion progress bar upload animated'],
  'mo-wait': ['Two bars chase along a rail while an update check runs, then the rail fills. Tap to replay.', 'motion progress indeterminate bar animated'],
  'mo-ring': ['A backup ring that fills with its percentage in the middle, then winds back. Tap to replay.', 'motion progress ring percent animated'],
  'mo-skeleton': ['Placeholder dots shimmer three times, then each one gives way to the real post. Tap to replay.', 'motion skeleton shimmer loading animated'],
  'mo-toast': ['Toasts rise in after SAVE: success, warning and a red error that shakes. Tap to replay.', 'motion toast notification error animated'],
  'mo-pull': ['Pull a chat list down, let go, and a new chat arrives while the ring spins. Tap to replay.', 'motion pull refresh list gesture animated'],
  'mo-typing': ['Three dots wave while the other side types, then the bubble stretches into the reply.', 'motion chat typing indicator animated'],
  'mo-send': ['A reply typed and sent: it flies into a bubble, then goes sending, sent and read in red.', 'motion chat send read receipt animated'],
  'mo-voice': ['A voice note whose icon dots fly from play to pause to replay, each to its own place. Tap to replay.', 'motion voice note play pause icon morph migration transport animated'],
  // watch: smartwatch faces, the time from the device clock, the sky worked out from the date
  'watch-analog': ['An analog watch face on the device\'s time. The seconds hand sweeps round with a red tip.', 'watch clock analog hands time animated'],
  'watch-digital': ['Hours over minutes in big dots. The seconds run round the edge of the screen, the current one in red.', 'watch clock digital time seconds animated'],
  'watch-complications': ['The time, the date and four dials: battery, pulse, outside temperature and the moon. The red dot beats with the pulse.', 'watch clock complications pulse battery moon animated'],
  'watch-moon': ['The moon\'s phase, worked out from the date on your device. The red dot is today on the lunar month.', 'watch moon phase lunar astronomy clock'],
  'watch-tide': ['A tide clock run by a simple model, as an illustration. The hand turns once a tide and the water fills the dial.', 'watch tide clock model illustration water'],
  'watch-sun': ['Sunrise and sunset in London on a 24-hour dial, worked out from the date. The sun is the red dot.', 'watch sun sunrise sunset daylight astronomy clock'],
  'watch-world': ['Local time and four cities, summer time included. Tap a row to show that city\'s time large.', 'watch world clock time zones cities control'],
  'watch-steps': ['Today\'s steps filling a ring toward an 8000 goal, with each hour\'s steps as small bars below.', 'watch steps fitness ring goal chart'],
  'watch-faces': ['One watch with all eight faces. It steps through them from the moon until you tap: right half for next, left for back.', 'watch faces switcher swipe control animated'],
  // world: live world data on the Earth in dots, day and night worked out on the device
  'world-iss': ['The ISS right now on a dot globe, with the path it flew and the path ahead. The position updates every 10 seconds.', 'iss space station orbit globe live data'],
  'world-quakes': ['Earthquakes of magnitude 2.5 and up from the past day, sized by magnitude. The newest is red. Data from the USGS.', 'earthquakes usgs map magnitude live data'],
  'world-daynight': ['Where it is day and night right now. The Sun\'s position comes from the date on your device, with no network.', 'day night terminator sun map clock'],
  'world-stars': ['The stars over you now on a star wheel that turns with the clock. Drag it through the night, tap a star for its name.', 'stars sky night planisphere constellations astronomy sidereal clock time keyboard control animated'],
  'world-trail': ['Mount Fuji and the Yoshida Trail in dot relief. Drag the profile to walk the hiker, drag the mountain to move the sun.', 'mountain fuji trail hiking terrain relief elevation profile map animated control'],
  // tree: a world tree grown by space colonisation, every branch a timeline
  'tree-timelines': ['A world tree where every branch is a timeline. New ones sprout, old ones fade, and a tap splits one from any branch.', 'tree world tree timelines branches roots growth space colonisation l-system animated control'],
  // frames: background shots in dots
  'frames-rain': ['A night city through rainy glass. Each drop shows the street flipped. Drag to wipe the fog, tap to knock drops loose.', 'rain window city night bokeh drops fog anime background animated control'],
  'frames-city': ['A city at night across a river, in three layers of towers. Drag to pan, tap a tower to switch its windows off and on.', 'city night skyline towers river train traffic beacon anime background animated control'],
  'frames-crossing': ['A country railway crossing under a towering summer cloud. Tap to call a train, drag sideways to move from noon to dusk.', 'railway crossing train cloud summer sky barrier signal power lines dusk anime background animated control'],
  'frames-snow': ['A small filling station at night in falling snow. Drag to blow the snow, tap the canopy to flicker its lamps.', 'snow filling station gas petrol night winter pines car headlights price sign anime background animated control'],
  // arcade: small games (#131), an attract loop until the first press, best scores on the device
  'arc-knock': ['A rhythm memory game. Listen to the knocks round the ring, then knock the same beats back. Tap, click, Space or Enter.', 'game rhythm memory beat tap keyboard control animated'],
  'arc-hopline': ['A one-button runner on two rails. Tap, click, Space or Enter to hop rails past gaps and posts. Sparks score five.', 'game runner one button reflex rails keyboard control animated'],
  // desk: a dot-matrix printer (#464), a receipt of the visit every 15 s, read on the device
  'desk-printer': ['A 9-pin printer prints a receipt of your visit. Tap or press PRINT for another; drag down or press TEAR to tear it off.', 'printer dot matrix receipt paper 9-pin tractor feed visit keyboard control animated'],
  // desk (#618): a printing calculator and a label maker, a demo of their own until the first press
  'desk-calc': ['An adding machine with a paper tape. Type a number and press + or -; TOTAL prints the sum in red and starts again.', 'calculator adding machine tape paper print sum keypad keyboard control animated'],
  'desk-label': ['A label maker that punches white letters into red tape. Turn the wheel to a letter and press PUNCH, or type a word.', 'label maker embossing tape wheel letters punch typing keyboard control animated'],
  // desk (#673): a typewriter, typing a pangram on its own until the first key
  'desk-typewriter': ['A typewriter. Tap a key and its typebar strikes the paper; the bell rings and the carriage returns at the end of a line.', 'typewriter keys typebar carriage bell paper ribbon typing keyboard control animated'],
  // optics: a film camera viewfinder (#459), the focus drifts in until the first touch
  'optics-finder': ['A camera viewfinder. Drag or use the arrow keys until the split circle lines up; tap or Space fires the shutter.', 'camera viewfinder focus split prism lens halftone street photo animated control'],
  'optics-darkroom': ['A photo print develops in a tray under a red safelight. Drag to rock the tray, tap to lift the print out.', 'darkroom photo print develop tray safelight halftone film street night animated control'],
  'arc-pinball': ['A pinball table. Hold the bottom right corner to pull the plunger, then tap either half of the card to flip.', 'game pinball flipper bumper plunger ball physics keyboard control animated'],
  'arc-poise': ['A balance puzzle with no timer. Tap a side or press an arrow key to place the red weight. Three alike vanish.', 'game puzzle balance turn based keyboard control animated'],
}
