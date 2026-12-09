/**
 * The essay's words (#540): one source for the page (`./Essay.tsx` renders them around its live figures) and the static
 * HTML a crawler reads (`scripts/site/seo-html.ts`), so the two can't drift. Pure data with no imports: vite.config.ts
 * counts its words for the reading time.
 *
 * Prose uses the blog's inline markdown (`src/blog/markdown.ts` `inline`): `code`, **bold**, *italics* and
 * [links](/board/). Every section links at least one board (`scripts/site/seo-check.ts` checks the built page).
 * Visitor text, so `docs/WRITING.md` applies and `scripts/site/prose-lint.ts` reads every `text` and `title`.
 */

/** The essay's live figures, one chunk each (`./Essay.tsx`). */
export type FigId = 'resolution' | 'pipeline' | 'quantize' | 'lattice' | 'accent' | 'departures' | 'masks' | 'instrument' | 'light' | 'sim' | 'flicker' | 'mirror' | 'ir' | 'surfaces' | 'agents'

export interface EssayFigure { fig: FigId; minHeight: number; wide?: boolean; text: string }
/** A paragraph, a numbered list, a signature moment, a live figure (its caption is `text`) or the credits list. */
export type EssayBlock =
  | { text: string }
  | { steps: readonly { text: string }[] }
  | { moment: number; title: string; text: string }
  | EssayFigure
  | { credits: readonly { text: string }[] }
/** `toc` is the shorter name in the contents list and the site bar's section menu. */
export interface EssaySection { id: string; num: string; title: string; toc: string; blocks: readonly EssayBlock[] }

export const ESSAY_LEDE = {
  text: 'Notes from building a dot-matrix renderer for interfaces. It started as a hobby and kept growing. A field goes in and is sampled onto a grid. Each sample is rounded to one of a few dot sizes, and the result comes out grey with one red. Every figure on this page is the real engine running in your browser, so poke at them. Nothing here is for sale.',
}

const TD = 'https://teenage.engineering/', DITHERPUNK = 'https://surma.dev/things/ditherpunk/', STBN = 'https://developer.nvidia.com/blog/rendering-in-real-time-with-spatiotemporal-blue-noise-textures-part-1/'
const SPLITFLAP = 'https://github.com/scottbez1/splitflap', RD = 'https://www.karlsims.com/rd.html', DWITTER = 'https://www.dwitter.net/', TIXY = 'https://tixy.land/'

export const ESSAY_SECTIONS: readonly EssaySection[] = [
  { id: 'why', num: '01', title: 'Why dots', toc: 'Why dots', blocks: [
    { text: 'Most interfaces today are smooth. Surfaces use gradients, corners use many radii, and each state gets its own colour. It looks fine, and every app looks alike. A dot matrix gives you much less: a fixed grid of lights, a few brightness levels and one colour that means something. Nothing else is allowed.' },
    { text: `That sounds limiting, and it helps. A hard limit makes decisions for you. You don't choose a font weight, because there isn't one. You don't pick a shadow, because a dot can't cast one. You are left with composition, tone and timing, and that is where the design work was anyway. Train departure boards, VFD clocks, the [Teenage Engineering](${TD}) OP-1 screen and the LED panels on the backs of phones all stick in memory. Each one had very little to work with and used it well.` },
    { text: 'Dot/480 gives ordinary interface widgets (clocks, sliders, timers, status cards) that look, and I never draw one by hand. The [Micro UI](/henry/) board is a small OLED system built this way: clock, music, timer and weather. The method fits in one line: *every dot is a sample of a function.* Below is a lit sphere. It is a function of two numbers. The slider sets how many times we ask that function for a value.' },
    { fig: 'resolution', minHeight: 420, text: 'Drag the slider. The field has no resolution of its own. At 8×8 it is a blob of light. At 24×24 it is a sphere. Past 48 it starts to look like a photo and stops looking like dots. Most Dot/480 cards sit between 25 and 144 dots a side.' },
    { text: 'It reads best in the middle: few enough dots that you can see each one, and enough that the shape survives. The whole look lives in that range. The rest of this essay is about staying inside it.' },
  ] },
  { id: 'pipeline', num: '02', title: 'Field → sampler → renderer', toc: 'Field, sampler, renderer', blocks: [
    { text: 'Every visual in Dot/480 goes through the same three stages, from a clock digit to a [webcam frame](/mirror/). There is no fourth stage.' },
    { steps: [
      { text: '**Field.** A pure function `f(u, v) → 0..1` over the unit square. Text is a field (glyph pixels), a ring is a field (distance to a circle), a photo is a field (luma lookup).' },
      { text: '**Grid sampler.** Asks the field for one value at each cell centre. It rounds that value to one of a few dot sizes and opacities, and picks a tone.' },
      { text: '**Renderer.** Turns dots into SVG or Canvas. Sparse, still cards use SVG, so you can copy and paste them. Cards past about 2,000 dots, or cards that move, use Canvas.' },
    ] },
    { text: 'The left panel samples the field so finely, with no rounding, that it looks smooth. The right panel samples the same function at a pitch you choose. Drag the blob in either one. Then lower the pitch. Detail goes in a fixed order: thin necks first, then soft edges, then whole lobes.' },
    { fig: 'pipeline', minHeight: 440, text: 'Three metaballs; your pointer moves one. The same field, sampled two ways. The arrow keys move the blob too.' },
    { text: 'This gets you three things. First, density is one number. The same card renders at 25×25 on an LED panel or at 144×144 on a retina screen, and nobody redraws it. Second, effects are maths on the field. A mask, a light or a spring is a function of the field, so it needs no new code path. Third, a card is a pure function of its inputs (`t`, `data`, the pointer). It renders the same in a browser, a test, a worker or on a device. Snapshots never change between runs, so golden-image tests work.' },
  ] },
  { id: 'quantize', num: '03', title: 'Quantization and the squircle', toc: 'Quantization and the squircle', blocks: [
    { text: 'The sampler throws away detail in one place, on purpose: it rounds. A field value of 0.63 becomes one of five dot sizes (`quantizeSteps: 5`). With five steps, a smooth gradient turns into visible terraces, and those terraces are the look. Turn rounding off and the card looks like a cheap photo filter. Set it to two and you have a 1-bit LCD.' },
    { text: 'The second number is the shape of the dot. Dot/480 has no shape presets. A dot is a superellipse, `|x|ⁿ + |y|ⁿ = 1`, and one roundness knob `r` sets the exponent: `n = 2 + 30r²`. At `r = 0` you get a circle (n = 2). At 0.25, the default, you get a soft squircle (n ≈ 3.9). At 1 you get a near-square (n = 32). Because `r` is squared, most of the slider stays near the round end, where the eye notices small changes most.' },
    { fig: 'quantize', minHeight: 300, text: 'A ramp with a bump on it. The step count sets how many dot sizes exist. Roundness sets the shape of each dot. Both are continuous, so you never need a new preset.' },
    { text: 'One continuous knob beats presets, because presets multiply. "Rounded", "pill" and "square" become a design-system argument. An exponent slides smoothly between them. Card corners use the same curve at a larger size, so the card frame and its dots always match. The [Squares](/squares/) board draws with square cells that sit apart, or fuse where they match.' },
  ] },
  { id: 'lattice', num: '04', title: 'Lattices and sites', toc: 'Lattices and sites', blocks: [
    { text: 'Most dot-matrix toys make the same mistake. They need a big number, so they scale the 5×7 font by four, and each font pixel becomes a 4×4 clump of small dots. The clumps look like a mosaic. A real panel shows a big numeral with *bigger lights*, spaced further apart.' },
    { text: "So in Dot/480 every layer can sit on its own `lattice`: a coarser grid whose dots are `k`× further apart and `k`× larger than the card's. A big numeral on lattice 2.5 is a few dozen big dots, one per font pixel. Curves use `sites` the same way. A ring is a set of dot centres spaced evenly along the circle. Cutting a ring shape out of the square grid would leave jagged stairs where the circle crosses each row." },
    { fig: 'lattice', minHeight: 300, text: 'Toggle between the two. The "42" and the ring stay the same; only the dot placement changes. The clusters look like a scaled-up bitmap. The lattice looks like hardware.' },
    { text: 'So the rule is: **bigger elements use a coarser lattice or dot sites, never clusters of small dots.** A card mixes pitches like a real control panel: tiny dots for labels and ticks, big dots for the one number that matters. The falling-block game on the [Squares](/squares/) board draws its score on a 1.5× lattice.' },
  ] },
  { id: 'accent', num: '05', title: 'One accent', toc: 'One accent', blocks: [
    { text: "Dot/480 has one colour, Signal Red `#FF3B30`. Everything else is four greys on near-black. Red marks the one thing a card is about: something *live* (recording, boarding), something *hot* (a thermal body, an urgent timer) or the *primary* series in a chart. Hover and focus never use it. If you can't say why a dot is red, make it grey." },
    { text: "The three cards below are a progress bar, a live status dot and a pair of sliders. The lower slider is a live level. Flip the switch to give the sliders their own accent." },
    { fig: 'accent', minHeight: 300, text: "With one red, your eye goes to the live state first. With two colours, your eye has two places to go and settles on neither, and the slider in the second colour looks like an ad. (That second colour exists only in this figure: blue, or red when the theme's accent is blue.)" },
    { text: 'Red means something because there is so little of it. If every card got its own accent, every board would be a rainbow. So the limit is one red per board. On the [heartbeat](/heartbeat/) board below, one card pulses in white where it could be red, because another card on that board already uses red.' },
  ] },
  { id: 'motion', num: '06', title: 'Motion', toc: 'Motion', blocks: [
    { text: 'On a real dot display, dots switch on and off and change size, and now and then a whole panel flips. Nothing slides between positions. So motion in Dot/480 uses the same moves: masks, flaps and springs. Each one is a function of time, worked out per dot.' },
    { text: '**Masks.** An entrance is a threshold map. Every cell gets a number from 0 to 1, and its dot appears once progress passes that number. A Bayer matrix gives the classic ordered dissolve. Interleaved gradient noise looks less like a grid. A radial or curtain mask sweeps the same reveal across the card. Exits run the mask backwards, and an update dissolves the old frame into the new one.' },
    { fig: 'masks', minHeight: 380, text: "Pick a mask to replay the platform card's entrance. The card and its 900 ms timing stay the same; only the mask changes." },
    { text: `**Split-flap.** The [Departures](/departures/) board is modelled on the [Solari boards](https://en.wikipedia.org/wiki/Split-flap_display) and on Scott Bezek's open-source [splitflap](${SPLITFLAP}) hardware. Each character cell flips through the alphabet to its target, folding about its middle. The rows update from top to bottom. The station clock's red second hand sweeps the dial in 58.5 seconds, then waits at twelve for the minute to tick, like the Swiss railway clock it copies.` },
    { fig: 'departures', minHeight: 300, text: 'The Departures board, live. Everything on it is a pure function of the board clock, so a snapshot at `t = 12.5 s` always gives the same frame.' },
    { text: "**Springs.** When data changes, the value moves on a critically damped spring (half-life 0.12 s). Every frame it snaps to the nearest cell, so a knob's dot never sits between two positions. Releasing a press uses an under-damped spring, which overshoots once. You can feel both in the next section." },
  ] },
  { id: 'interaction', num: '07', title: 'Interaction', toc: 'Interaction', blocks: [
    { text: "In Dot/480, interaction is state in the card's data, and the card draws it in dots. A card declares its controls (a knob, a slider, an XY pad), each a box in cell space. The input layer turns pointer, touch, wheel and keyboard events into changes to `data`, and puts `hover`, `pressed` and `focus` into the frame context. The card then redraws through the same pipeline. Hover is a soft pool of white light, never red. A press shrinks the dot by one quantize step. Focus is a ring of marching dots, three on and two off." },
    { fig: 'instrument', minHeight: 300, text: 'Instrument knobs, live. Drag in a circle, scroll, or Tab to one and use the arrow keys. Each detent is one whole lattice step. Each card also has a real, invisible control on top for screen readers.' },
    { text: "Two rules keep it on the grid. **Drags move by whole dot columns**: a value moves one column at a time, so the thumb always sits on dots. **Hit areas grow, dots don't**: a tiny target gets invisible padding up to 24 px (44 px on touch), so accessibility never changes the picture. The knobs above come from the [Instrument](/instrument/) board, a synth you can play." },
  ] },
  { id: 'light', num: '08', title: 'Light and material', toc: 'Light and material', blocks: [
    { text: 'Light is a field too. A shape becomes a signed distance, the distance becomes a height map, and the height map gives normals. All of that is computed once and cached. Each frame, only the light moves. Lambert shading lights the body and Phong adds the highlight, and both are rounded into tone bands. A highlight is drawn two quantize steps above the dot under it. That is how a dot display shows gloss.' },
    { text: "A material is a rule about which dots to draw. Matte splits the Lambert shading into three grey bands. Glass shifts what's behind it along the normal, by whole cells. Fabric dithers between neighbouring dot sizes with a 4×4 Bayer matrix. Emissive draws the shape plus a dim halo, with a one-dot gap between them. None of them adds a colour. On the [Light](/light/) board you drag the torch across gloss, metal and fabric." },
    { fig: 'light', minHeight: 340, text: 'Left: the torch card. Your pointer is a point light over a domed power button. Move it away and the light drifts on its own. Right: the level-03 corridor with the lights off.' },
    { moment: 5, title: 'Torch in the Dark.', text: "The right-hand card is level-03, one of the favourite reference cards, with its lights off. Your cursor is the only light in the hall. It fades with the square of the distance over the corridor's own tones. Dust shows only where the torch reaches. One red invader at the end of the hall glows on its own. Its game, HIVE, is on the [Levels](/levels/) board." },
  ] },
  { id: 'sim', num: '09', title: 'Simulation', toc: 'Simulation', blocks: [
    { text: `Some fields have state: sand that piles up, chemicals that spread. Dot/480 treats a simulation as a field with memory. It steps at a fixed rate, gives the same result from the same seed, and can rewind to any step, so a snapshot at \`t\` is still a pure function of \`t\`. Falling sand and Game of Life are cellular automata on the card grid. The coral is a [Gray-Scott reaction-diffusion](${RD}) system on a coarser lattice, which keeps each step cheap and the dots big. The [Living](/sim/) board runs all three.` },
    { fig: 'sim', minHeight: 300, text: 'Left: the Hourglass clock from the [Lock](/lock/) board. Middle: falling sand. Right: reaction-diffusion. On a phone, tilt it to tip the hourglass stream.' },
    { moment: 1, title: 'The Hourglass Clock.', text: 'Each minute, the digits that change drain off the card, bottom rows first. New grains pour in and settle into the next time. The colon then becomes the neck of the glass: one grain a second falls through it onto a heap of sixty. The grains fall in whole lattice steps under real gravity. The heap forms a cone because every grain lands on the two below it.' },
  ] },
  { id: 'halftone', num: '10', title: 'Halftone and temporal stability', toc: 'Halftone and time', blocks: [
    { text: `Photos are the one place Dot/480 skips quantization, because in a photo the tone is the content. Photos go through a halftone ladder with two steps. Step one is an ordered multi-level threshold. Step two follows the image's structure. An edge-preserving filter removes sensor noise from flat areas, local contrast goes up where the image is flat, and dithering turns off on edges. A jawline becomes a clean contour, and a cheek stays smoothly dithered. [Surma's Ditherpunk](${DITHERPUNK}) starts from this problem, and this essay borrows its name.` },
    { text: `With video, the picture also changes over *time*. Threshold a webcam frame with fresh noise each frame, and every dot near an edge flips 30 times a second. The picture shimmers like a shower door, even when nothing moves. The fix has two parts. First, use [spatiotemporal blue noise](${STBN}) (STBN), which spreads thresholds evenly in space and across frames. Second, give every cell a memory. It keeps its threshold slice until its input really changes, and it only switches level once the input clears the boundary by a margin (hysteresis). A still scene then holds one fixed blue-noise pattern, and only moving areas get fresh thresholds.` },
    { fig: 'flicker', minHeight: 300, text: 'One still portrait with new sensor noise every frame, halftoned three ways. The number under each panel is how many dots changed since the last frame. Raise the noise and compare.' },
    { text: "On a still scene, the engine's own test allows at most 10% of the dot changes that plain thresholding makes per frame. The real number is far lower. That is why a webcam mirror can sit on a dashboard without making anyone seasick." },
    { fig: 'mirror', minHeight: 340, text: 'Drag across the portrait to scratch it.' },
    { moment: 2, title: 'The Mirror that Heals.', text: 'The mirror shows the step-2 halftone of a portrait built from fields. On the [mirror](/mirror/) board, with your camera on, it shows you. Scratch it and the damage grows back from its edges inward. A cell heals faster when more of its neighbours are whole. The scar closes as a front of faint, flickering dots and ends on the exact original halftone, dot for dot. On the [Heal](/heal/) board you scratch the dots and watch them grow back.' },
  ] },
  { id: 'ir', num: '11', title: 'Field IR', toc: 'Field IR', blocks: [
    { text: 'A card is a pure function, so it can also be data. Field IR (`dot`) is a tiny expression language for fields. It has `u`, `v`, `t`, the pointer, `data.*`, `let` and bounded `for` folds, and about twenty built-ins that each map to one GLSL function. Every loop has a bound, and there are no closures and no host access. A program can only compute numbers, and its size and work are capped before it runs. The same source compiles to a JS closure for the CPU and to GLSL for the GPU. It also saves as JSON, so an agent can write it and a device can run it.' },
    { text: `The idea comes from [Dwitter](${DWITTER}) (a demo in 140 characters) and [Tixy](${TIXY}) (a 16×16 grid driven by one expression of \`t, i, x, y\`). Edit the program below. If you make a mistake, you see the error, and the card keeps running the last program that worked. Every card on the [Programs](/ir/) board is written this way.` },
    { fig: 'ir', minHeight: 420, text: 'Your program on a 3× lattice. "Open in MAKE · CODE" opens it in the editor as a share link, compressed into the URL, with a scrubber, data sliders and a remix graph.' },
  ] },
  { id: 'surfaces', num: '12', title: 'One field, three surfaces', toc: 'Three surfaces', blocks: [
    { text: "The figure below runs one timer on three displays, like the [Surfaces](/surfaces/) board. A `DeviceProfile` describes a physical display: its grid, its mask, how many levels a pixel has, its gamma and its physics. `toDevice` samples the card onto that grid. Tiny grids get a hand-tuned version of the layout, because resampling 5×7 text onto 25×25 turns it to mush. Bigger grids are resampled by area. Then each device's simulator adds what the hardware does: LED bloom, and a flip-disc's column scan with the overshoot of a real disc with inertia." },
    { fig: 'surfaces', minHeight: 240, wide: true, text: 'One 60-second timer on a browser card, a 25×25 round LED matrix and a 28×14 flip-disc sign, on one board clock (synced across tabs).' },
    { moment: 3, title: 'One Field, Three Surfaces.', text: "Nobody redrew anything for these screens. The red arc on the browser card becomes full-brightness light on the one-colour devices, because they can't show red. The simulators copy what each panel really does: the LEDs bloom into their neighbours, and the discs overshoot before they settle." },
  ] },
  { id: 'agents', num: '13', title: 'Agents', toc: 'Agents', blocks: [
    { text: 'A coding agent in a terminal has five states (thinking, running a tool, waiting for you, failed, done). It shows them as a spinner and a sentence. This last experiment gives it a body, on the [Heartbeat](/heartbeat/) board. The heartbeat is a lobed metaball creature with one behaviour per state. Whatever drives it writes one number, `data.state`, and never draws. The card springs between states in about 0.4 s. It breathes slowly while thinking, a comet circles while a tool runs, and it pulses lub-dub in red only when it needs *you*.' },
    { fig: 'agents', minHeight: 300, text: "Switch the state an agent would write. Right: the same card resampled onto a phone's 25×25 back-panel LED matrix, so you can read the heartbeat with the phone face-down on a desk." },
    { moment: 4, title: 'Agent Heartbeat.', text: 'A card is a pure function of `t` and `data`, so anything can write the data. In the repo, the same card also runs as an [MCP App](https://github.com/modelcontextprotocol/ext-apps) inside a chat window, where the agent sets its state. `describe()` turns any card back into text, so a model can check what it drew. None of this needed new rendering code. The phone back on the right is the same card resampled, and the chat version is the same card in an iframe.' },
  ] },
  { id: 'credits', num: '14', title: 'Prior art', toc: 'Prior art', blocks: [
    { text: 'Every piece here existed before. Dot/480 puts them in one pipeline.' },
    { credits: [
      { text: "Henry Li's ESP-Mosaico concept screens for a 480 × 480 OLED device, posted on X in August 2026 ([first post](https://x.com/henry19840301/status/2090273665669874050), [second post](https://x.com/henry19840301/status/2090454612126146948)): where this project started. The first seven boards, starting with [Micro UI](/henry/), rebuild his sheets, and the 480 in Dot/480 is his screen." },
      { text: `[Ditherpunk](${DITHERPUNK}), Surma (2021): the essay that made dithering popular, and the reason this one exists. Its title is borrowed with thanks.` },
      { text: '[Explorable Explanations](https://worrydream.com/ExplorableExplanations/), Bret Victor: the idea that a reader should be able to touch the argument.' },
      { text: `[Dwitter](${DWITTER}) and [Tixy](${TIXY}) (Martin Kleppe): tiny programs as art, where the limit is the fun part.` },
      { text: `[Teenage Engineering](${TD}): hardware UI where every pixel is chosen on purpose.` },
      { text: `Split-flap boards (Solari di Udine) and [scottbez1/splitflap](${SPLITFLAP}): motion with real weight.` },
      { text: `Robert Ulichney's void-and-cluster blue noise (1993) and NVIDIA's [spatiotemporal blue noise](${STBN}): thresholds that don't shimmer.` },
      { text: `[Inigo Quilez's distance functions](https://iquilezles.org/articles/distfunctions2d/) and Karl Sims' [reaction-diffusion tutorial](${RD}).` },
      { text: "Gabriel Lamé's superellipse (1818), and every designer who argued about squircles since." },
    ] },
  ] },
]

/**
 * The closing paragraph. `boards` is the board count (`boardIds.length`, src/widgets/manifest.ts); `make` is the `make`
 * release flag, which adds the code-mode sentence.
 */
const OUTRO = {
  text: 'That\'s the tour. The rest of the site has {boards} [boards](/) of cards (try [Departures](/departures/), [Levels](/levels/) and [Lock](/lock/)), {make}and a [log](/about/) of what changed. To build an engine like this yourself, the other [blog](/blog/) posts walk through it with code you can copy.',
  make: { text: 'a [code](/?make=code) mode where you write your own fields and share them as links, ' },
}
export const essayOutro = (boards: number, make: boolean): string => OUTRO.text.replace('{boards}', String(boards)).replace('{make}', make ? OUTRO.make.text : '')

/** Every word a reader sees in the essay's text (prose, captions, moments, credits), links as their text: the reading time. */
export function essayText(boards: number, make: boolean): string {
  const all = [ESSAY_LEDE.text, ...ESSAY_SECTIONS.flatMap(s => [s.title, ...s.blocks.flatMap(b => ('steps' in b ? b.steps.map(x => x.text) : 'credits' in b ? b.credits.map(x => x.text) : 'moment' in b ? [b.title, b.text] : [b.text]))]), essayOutro(boards, make)]
  return all.join('\n').replace(/\]\([^)]*\)/g, ']').replace(/[[\]*`]/g, '')
}
