/**
 * One plain line per board and per picker group (docs/UX-PLAN.md §4.2): what it is and what to try.
 * Its own chunk, fetched with the first board, so the words stay out of the first-load budget.
 */
import type { BoardGroupId, BoardId } from './manifest'

export const boardBlurbs: Record<BoardId, string> = {
  henry: 'A tiny OLED operating system: clock, music, timer, weather. Every glyph is sampled dots.',
  deerflow12: 'Twelve dashboard cards: agents, devices, sensors, retail, a game and vision AI.',
  mosaic: 'A command-centre mosaic with ambient light: thermal, EV charge, sleep and a mini game.',
  henry3: 'A personal assistant’s day: power, focus, breathing and a morning greeting.',
  metro: 'Transit, air quality, news and a race lap on one quiet board.',
  ride: 'A phone-like system: ride, calendar, memo, wiki, notifications and apps.',
  audio: 'Audio gear in dots: vibe pad, MIDI, recorder, radio and a live interpreter.',
  departures: 'A split-flap departures board, flipping letter by letter.',
  instrument: 'A playable synth: turn the knobs, program the sixteen steps and press play. Sound on.',
  ir: 'Cards written as Field IR programs. The same code runs in MAKE · CODE.',
  cinema: 'Seven animated scenes from the Afterlight cycle: light, motion and silhouettes.',
  light: 'Lit dots: drag the torch across gloss, metal and fabric, or steer a boat into a lighthouse’s red sector.',
  levels: 'HIVE, a dot-matrix game. Level 03 sits on the AUDIO board, where the game began. Press start and play with keys, a gamepad or touch. CREST is a driving game you play right on the card, and LOCK-ON looks down on a city through a machine’s round eye: hold on a drone to lock, let go to fire.',
  heartbeat: 'How an AI agent could show its state: thinking, running a tool, waiting, done.',
  sim: 'Fields that live: reaction-diffusion, falling sand and the Game of Life.',
  lock: 'Lock-screen moments: an hourglass, a long-press unlock, a notification, idle.',
  live: 'Real data: the weather, a now-playing feed, GitHub contributions and the aurora from the live Kp index.',
  mirror: 'Your camera as halftone dots, a shadow puppet, a hand mode that drives every card, and a koi pond your hand stirs. Video stays on your device.',
  gpu: 'Up to half a million dots, each computed on the GPU: a plasma and a starfield.',
  surfaces: 'One field on three surfaces: browser, glyph matrix and flip-disc.',
  components: 'The building blocks: toggles, sliders, knobs, tabs and a keypad. All of them work.',
  type: 'A variable dot typeface: weight and width knobs, morphs, a marquee. Type your own.',
  physics: 'Dots you can touch: splash a word, stir ink, grab the flag, poke the jelly, throw a dot, tilt a wing in the wind tunnel until it stalls.',
  scope: 'The instrument seen as signal: oscilloscope, spectrum and your microphone.',
  heal: 'Scratch the dots with your cursor and watch them grow back.',
  algorithms: 'Four niche algorithms drawing in dots: Voronoi stippling, a strange attractor, wave function collapse and frost growth.',
  workshop: 'Four materials that grow, break and fold: a snowflake on the glass, a frost fern, a kintsugi plate that mends itself and a paper fold.',
  pond: 'A koi pond and other small ecosystems, drawn in glyph tiles. Tap to feed, hold to lure.',
  squares: 'Square cells that sit apart, fuse where they match, turn and get cut. Games, portraits, old screens, generative prints and two floors that never repeat.',
  fractals: 'Five fractals in dots: a Julia set walking the Mandelbrot map, orbit traps, popcorn, a chaos-game flame and an eight-fold icon.',
  oldschool: 'Demo effects from the late 1990s: a brick tunnel, a flower, a floor to the horizon, drifting clouds, a screen filming itself and a three-armed star.',
  scenes: 'Small 3D scenes traced onto big dots: a turned vase, a twisted column, a walk through a field of posts and a swinging chain.',
  dash: 'A car dashboard that drives itself in a loop. Touch any control and the car is yours: gears, signals, speed, charge.',
  kinetic: 'One word in big dots, moved eight ways: flipped, melted, scrambled, waved, typed, pulled, blown apart and held up in cards by a stadium crowd. Tap a flap to change the word.',
  faces: 'Four dot faces that watch your cursor, blink, react when you tap them and get sleepy at night.',
  charts: 'Seven charts in dots that grow in and swap between two data sets, and a Galton board that draws a bell from falling balls. Hover or tap a chart to read the nearest point.',
  motion: 'Small interface moments in dots: loaders, progress, skeletons, toasts, pull to refresh and chat. Tap a card to replay it.',
  watch: 'Eight smartwatch faces in dots: hands, big digits, moon, tide, sun, world time and steps. The last card wears them all.',
  world: 'The Earth in dots, live: where the ISS is now, the past day’s earthquakes, and where it is day and night right now.',
  tree: 'A world tree in dots where every branch is a timeline. Tap a branch to split a new one and watch the old ones fall away.',
  arcade: 'Four small games made for the dot grid: knock a rhythm back, hop between two rails, keep a beam level, play a pinball table. Tap a card to play. Your best score stays on this device.',
  desk: 'Four desk machines in dots. A 9-pin printer prints a receipt of your visit, read on this device. An adding machine prints your sums on a paper tape. A label maker punches words into red tape. A typewriter types what you type and rings at the end of a line.',
  optics: 'A film camera’s viewfinder in dots. Drag to rack the focus until the two halves of the split circle line up, then tap to fire the shutter and move on down the street.',
  frames: 'Background shots in dots, like stills from an anime. A city at night through rainy glass, the same city seen clearly across the river, and a country railway crossing under a summer cloud: wipe the fog, pan the skyline, call a train.',
}

export const groupBlurbs: Record<BoardGroupId, string> = {
  start: 'A short tour of what this dot matrix can do.',
  ui: 'Whole interface kits drawn only with dots.',
  data: 'Boards that show changing data: weather, transit, an agent’s state.',
  play: 'Touch it, play it, hear it.',
  engine: 'Engine demos: programs, light, simulation, half a million dots.',
}

/**
 * Where the project started: Henry Li's ESP-Mosaico concept screens for a 480 × 480 OLED device, posted on X on
 * 20 Aug 2026. The first seven boards rebuild his reference sheets (`public/images/`, docs/BLOCK-INVENTORY.md), and
 * the "480" in Dot/480 is his device's size. ABOUT, the essay and docs/CREDITS.md carry the same credit.
 */
export const conceptCredit = {
  by: 'Henry Li',
  handle: '@henry19840301',
  profile: 'https://x.com/henry19840301',
  posts: [
    'https://x.com/henry19840301/status/2090273665669874050',
    'https://x.com/henry19840301/status/2090454612126146948',
  ],
  /** The boards whose cards rebuild his sheets: the default for each card on them (a card's `concept` overrides it). */
  boards: ['henry', 'deerflow12', 'mosaic', 'henry3', 'metro', 'ride', 'audio'] as readonly BoardId[],
} as const

/** Whether a card on `board` carries the concept credit on its widget page: its own `concept`, else the board's default. */
export const hasConcept = (board: string, card: { concept?: boolean }): boolean =>
  card.concept ?? (conceptCredit.boards as readonly string[]).includes(board)
