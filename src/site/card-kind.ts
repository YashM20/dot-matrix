/**
 * What kind of thing a card is, for its search title (#540 Phase B item 10): a card named `Home` or `Pip` says little in
 * a search result, so a one-word name gets the noun its first tag stands for (`Home Clock`, `Pip Face`). Names of two
 * words or more already say what they are and stay as they are. Pure data, read by `widgetPageMeta` (./meta.ts).
 */

/** First tag → the noun a one-word card name gets. A tag not listed here adds nothing. */
const KIND: Readonly<Record<string, string>> = {
  game: 'Game', ui: 'Control', ai: 'AI Status', squares: 'Tiles', motion: 'Animation', watch: 'Watch Face', life: 'Simulation',
  dash: 'Car Gauge', synth: 'Synth Control', light: 'Light Study', kinetic: 'Kinetic Type', chart: 'Chart', film: 'Film Scene',
  type: 'Type', transit: 'Transit Display', physics: 'Physics Toy', oldschool: 'Demo Effect', audio: 'Audio Display', fractal: 'Fractal',
  camera: 'Camera', scenes: '3D Scene', material: 'Material', lock: 'Lock Screen', face: 'Face', algorithm: 'Algorithm',
  surface: 'Display', sim: 'Simulation', photo: 'Photo', health: 'Health Tracker', weather: 'Weather', settings: 'Settings Screen',
  music: 'Music Player', mascot: 'Mascot', ir: 'Dot Program', iot: 'Smart Home Panel', heal: 'Mirror', gpu: 'GPU Shader',
  fitness: 'Fitness Tracker', clock: 'Clock', xray: 'X-Ray', tree: 'Timeline', travel: 'Travel Pass', timer: 'Timer', thermal: 'Thermal Monitor',
  system: 'System Status', stars: 'Star Field', sleep: 'Sleep Tracker', shopping: 'Shopping List', security: 'Security Screen',
  ride: 'Ride Tracker', retail: 'Retail Dashboard', rain: 'Rain Scene', railway: 'Railway Scene', radio: 'Radio', race: 'Race Tracker',
  progress: 'Progress Bar', printer: 'Printer', power: 'Power Monitor', notifications: 'Notification', notes: 'Notes', news: 'News',
  mountain: 'Mountain Scene', morning: 'Greeting', midi: 'MIDI Controller', messages: 'Messages', memo: 'Voice Memo', lift: 'Lift Display',
  iss: 'ISS Tracker', home: 'Smart Home Panel', github: 'Contribution Graph', focus: 'Focus Timer', ev: 'EV Charger', entertainment: 'Player',
  earthquakes: 'Earthquake Map', day: 'Day and Night Map', crank: 'Crank', city: 'City Scene', car: 'Car Display', calendar: 'Calendar',
  breathing: 'Breathing Guide', aurora: 'Aurora Forecast', apps: 'App Grid', air: 'Air Quality Monitor',
}

/**
 * A card's name with its kind noun when the name is one word (numbers aside: `Level 03`, `Exit 14`) and doesn't
 * already say it: `Timer` stays `Timer`, `Lift` becomes `Lift Display` (never `Lift Lift Display`), `Home` becomes `Home Clock`.
 */
export function cardHead(name: string, tags: readonly string[] = []): string {
  const words = name.split(/\s+/).filter(w => !/\d/.test(w)), kind = tags.length ? KIND[tags[0]] : undefined
  if (!kind || words.length !== 1) return name
  // the noun starts with the name's word (`Lift` → `Lift Display`, `Stars` → `Star Field`): the noun says both
  const stem = (w: string) => w.toLowerCase().replace(/s$/, '').slice(0, 4), first = kind.split(' ')[0]
  if (stem(first) === stem(words[0])) return name === words[0] && kind.length > name.length ? kind : name
  return kind.split(' ').some(k => stem(k) === stem(words[0])) || name.toLowerCase().includes(kind.split(' ').at(-1)!.toLowerCase()) ? name : `${name} ${kind}`
}
