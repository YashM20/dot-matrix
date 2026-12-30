/**
 * The card page's "How it’s made" line (#540, round two): how a card is built from dots, one plain line a card, written
 * by hand from the card's own code (its fields and dot sites, the lattice sizes that matter, and what moves it). The
 * card page shows it in the facts table right after the Try line (`CardFacts`, src/components/widget/WidgetPage.tsx)
 * and the static block mirrors it (`scripts/site/seo-html.ts`), both from this file. It started with the cards whose
 * pages had the fewest words. `scripts/verify/card-made.ts` checks that no line names a card that is gone, the length,
 * and the mirror. Loads with the card page, never in the first load. Visitor text: docs/WRITING.md,
 * `scripts/site/prose-lint.ts`.
 */
/** The facts-table label the line sits under, on the card page and in the static block. */
export const MADE = 'How it’s made'

export const cardMade: Readonly<Record<string, string>> = {
  // ── RIDE ──
  'notifications': 'The 3 is a hero numeral on a 2.15-cell lattice, stretched 1.2 times tall. NEW is condensed caps on a 2.5-cell lattice. The inbox is 15 dot sites in a 5×3 grid, the newest one bigger and red. Nothing moves.',
  'ride': 'The speed ring is 54 dot sites with 13 left out at the bottom. Effort turns sites red from 2 o’clock on, 6 of them at the default. The 32 is a hero numeral on a 2.7-cell lattice, its .4 on a 2-cell one.',
  'henry-bear': 'Henry is a hand-drawn 24×26 sprite on a 3-cell lattice, and the bunny he holds is a 9×10 sprite on a 2-cell one. Two dotted rings of 78 and 93 sites frame them, the outer one cut open at the bottom.',
  'memo': 'SHIP and THE IDEA are hand-drawn condensed caps, 14 dots tall with 2-dot strokes, on a 1.8-cell lattice. Under them runs a rule of 27 dot sites that ends in one big red dot. It’s a still.',
  'apps': 'All nine icons share one lattice of 1.85 cells per dot. Five are hand-drawn bitmaps, the gear with its 8 teeth and the compass come from circle math, and the pulse and mountain are thick lines. A red dot marks Henry.',
  'wiki': 'The bear face in the middle is a 17×16 outline sprite on a 2.2-cell lattice. Seven notes sit round it, each one big dot site joined to the face by a spoke of small dots. One note is red.',
  'system-menu': 'Each menu row is the 5×7 font with two rows drawn twice, so 5×9 on a 1.65-cell lattice. SOUND is the selected row, white with a red dot on its left and a 7-dot leader on its right. The other rows are grey.',
  'last-password': 'The dial is a ring of 58 dot sites with three left out at 12 o’clock, where one big red dot sits. The masked password is 8 big dot sites, one per character. 24 ITEMS is 5×7 text on a 1.6-cell lattice.',
  'design-review': 'THU 20 is condensed caps 14 dots tall on a 2.3-cell lattice, and DESIGN REVIEW is 5×9 body text on a 1.4-cell lattice. A red now-line of 13 dot sites crosses both dotted rules, which leave a gap for it.',

  // ── METRO ──
  'cody': 'Cody is a 25×31 hand-drawn sprite placed as dot sites 3.28 cells apart, grey for the fur and white for the antlers, face and hooves. The red heart is a 7×6 sprite. WANTS COFFEE is tiny 5×7 text at a 1.4-cell pitch.',
  'metro': 'The 02 is a 3-dot-stroke face: each 5×7 glyph upscaled three times and laid out as dot sites about 2.5 cells apart. Below MIN, a route map of dot sites runs between two small rings, with a big red dot for you.',
  'deerflow-stars': 'The antlers are 71 loose dot sites measured off the reference, and a dot within 3 cells of an earlier one is dropped so none nearly touch. 80K is 2-dot-stroke digits set as free dot sites. One red dot sits in the right antler.',
  'tatooine': 'The two suns are discs of square-packed dots with radii of 36.5 and 22 cells, cut off three cells above the horizon. The horizon is a row of dots 2.53 cells apart with one red marker, and a small figure of dot sites stands below.',
  'afterlight': 'The profile is a halftone typed by hand: one digit from 0 to 9 per dot site on a 2.52×2.72 cell pitch, and the digit sets the dot’s size. Dot sizes skip quantization here. A red dotted line runs top to bottom.',
  'oxygen': 'The ring has 43 slots: 41 grey dots, one red dot for the last lit percent, then one empty slot before 12 o’clock. The 98 is the 5×7 font upscaled to 10×14 dot sites, and the % is a hand-drawn 7×10 sprite.',
  'home-quiet': 'QUIET is the 5×7 font upscaled to 2-dot strokes on a 2.1-cell lattice. The floor plan is three rooms of evenly spaced wall dots with gaps for the doors, and one big red dot sits in the room on the right.',
  'final-lap': 'P and 2 are 2-dot-stroke glyphs set as dot sites, the P on a slightly wider pitch than the 2. The lap trace is 31 dot sites measured off the reference, with a gap where the big red dot of the car sits. Nothing moves.',
  'newswire': 'Three headlines take turns, one word to a line, in a narrow 2-dot-stroke face set as dot sites. Every 6 seconds the next headline decodes over the last one, its letters scrambling until each one lands.',

  // ── CINEMA ──
  'cinema-signal': 'A gas giant lit from behind, its moon and the stars are one brightness field on a 57×57 lattice of 2.5 cells per dot, so brighter means bigger dots. The red beacon on the night side blinks on a 2.4 second loop.',
  'cinema-witness': 'The eye is drawn with math: two curved lids, an iris of radius 21 cells with 31 wavy fibres and a black pupil. The red catchlight is one lattice dot. The whole poster flickers like a projector, stepped at 12 frames a second.',
  'cinema-encore': 'The singer is one hand-placed 30-point polygon plus ellipses for her head, black against a follow-spot of radius 54 cells on a pleated curtain. The red is a rose at her feet. Her title decodes in letter by letter.',
  'cinema-sundown': 'The red sun is a disc of radius 32 cells with the mesas, the gunslinger and two cloud streaks cut out of it. Each lattice dot averages 9 samples of the scene, so edges land as smaller dots. Lone red specks are dropped.',
  'cinema-upstairs': 'The house is six black polygons against a moon of radius 21 cells, and value noise draws the moon’s dark patches and the fog. One upstairs window is red. The title decodes again at the start of every 16 second reel.',
  'cinema-keeper': 'The lighthouse, its two beams and the rock are shapes in one brightness field, and the sea is broken swell lines from value noise, one per lattice row. The lamp is the red. A slow breath and a shutter flicker dim the poster.',
  'cinema-exit-14': 'The road runs to a vanishing point under six pairs of lamps, and the title sits inside the overhead sign. The centre dashes are the only part redrawn each frame, rushing at you at 12 frames a second. The taillight bar is red.',

  // ── AUDIO ──
  'audio-levels': 'Each gauge is a 270 degree arc of dot sites from a ring of 41. The mic level dips with a voice made from two waves, and a peak dot holds for half a second before it falls. The numbers sit on a 2.1-cell lattice.',
  'level-03': 'The corridor is one perspective field baked once per card cell, with bricks, floor tiles and ceiling ribs repeating in log depth and fading with distance. Dot sizes skip quantization. The red invader is a 9×10 sprite on a 1.45-cell lattice.',
  'midi': 'AM7 is a condensed face 14 dots tall on a lattice of 3.05 cells per dot. Below it sits a row of eight big dot sites, the fourth one red. Each of the three faders is a dotted track with a cap of three dots.',
  'interpreter': 'The Chinese line is three hand-baked 15×16 bitmaps on a 1.5-cell lattice, so it needs no system font. Both waveforms scroll one recorded bar pattern at 3 bars a second, the lower one offset by 0.7 seconds.',
  'shopping': 'Each item has a grey ring of 25 dot sites. MILK’s ring holds a check drawn on the card’s own grid, COFFEE’s a red dot, and RAMEN’s stays empty. 2 LEFT is the condensed face on a 2.2-cell lattice.',
  'vibe-pad': 'Sixteen pads sit in a 4×4 grid, each outlined by 40 small dot sites with the corners left out. The icons are hand-drawn bitmaps on a 2-cell lattice, dimmed to 80 percent except the check, which also gets a red dot.',
  'recorder': 'The time is the condensed face on a 2.45-cell lattice, each colon dot one big site. The waveform is 28 mirrored columns of dot sites that scroll 3 bars a second past a fixed playhead marked by a red dot.',

  // ── COMPONENTS ──
  'ui-range': 'The rail is 31 dot sites 4 cells apart, brighter between the two ends. Each pin is one big dot 11 cells wide on a one-dot stem, above the rail or below it. The range on top is a hero numeral on a 1.8-cell lattice.',
  'ui-select': 'The box is a dotted outline of 92 sites with a chevron of five dots. The unit name sits on a 1.3-cell lattice. Open, a second outline holds four rows. Closed, the speed below is a hero numeral on a 2.5-cell lattice.',
  'ui-date': 'The month name sits on a 1.3-cell lattice. The year, the weekday letters and the day numbers are plain 5×7 text, with weekends a step dimmer. The chosen day gets a ring of 18 dot sites, and the chevrons are small triangles of dots.',
  'ui-status-dot': 'Online and busy are single dot sites 18 cells wide, one red and one grey, drawn as true circles. Away is a ring of 37 small dots with a radius of 7 cells. The captions are plain 5×7 text. Nothing moves.',

  // ── LIGHT ──
  'light-emissive': 'The bulb is a disc of full dots on a 2-cell lattice, its outer five dots one size step smaller. Its bloom is a blur of radius 4.5 dots with a one-dot gap, split into two tone bands. It lights itself and stays still.',
  'light-on-air': 'ON AIR is red 5×7 letters on a 3.2-cell lattice. Their glow is the letters blurred on a lattice twice as fine, with the insides of O, A and R kept dark, and it breathes on a loop of about 3.7 seconds.',
  'light-orb': 'The orb is a sphere of radius 21 dots on a 2-cell lattice, lit by the sun of your local hour and redrawn each minute. Its body falls into three tone bands, the highlight is one white dot, and its shadow slides along the floor.',

  // ── HENRY 3 ──
  'silhouette': 'The scene is a function, one value per cell. Smooth areas are dithered onto a 7-step size ladder with a blue-noise hash, so dot size and tone both carry the light. The hooded figure is a 25-point hand-drawn mask. Nothing moves.',
  'listening': 'Each of the 36 bars is a column of dot sites 2.5 cells apart, mirrored around a centre line. Bar heights mix slow sine waves with a per-bar jitter that changes six times a second, so it reads like speech.',
  'boarding-pass': 'The 14A is a hero in the smooth display weight, one dot per 3.7 cells. The route and BOARDING sit on a 1.3-cell lattice beside one big red dot. Nothing moves.',
  'sunburst': 'The sun is one red dot with seven rings of dots around it, 7.2 cells apart, all lined up on 16 spokes. The inner ring has 8 dots, and the outer two keep every other spoke in smaller, dimmer dots. Nothing moves.',
  'cardiology': 'The big A-07 uses the smooth display face on a 3.05-cell lattice, with 03 AHEAD on a 1.3-cell lattice below. The queue rail is dot sites 4.2 cells apart, its red knob 40% along. It holds still.',
  'midnight-circuit': 'The waveform is 48 mirrored bars of dot sites. A red playhead dot clears the bars around it, and the bars it has passed turn red. The 3:52 track starts at 1:47 and plays on in real time, looping at the end.',
  'good-morning': 'The 7 and 42 are hero numerals on a 2.5-cell lattice, the H and M on 1.8. The sleep chart is a step line on its own 2.8-cell lattice over a grid of tiny dots, with two red REM spikes. Nothing moves.',
  'power-ring': 'The ring is one circle of dot sites 3.6 cells apart, open at the bottom across 290 degrees. The red tail is the load, 31% of the sweep for 247 of 800 W. The 247 sits on a 2.5-cell lattice.',
  'inhale': 'Four rings of dot sites 3 cells apart swell and shrink by 3.5% on a sine that takes about 7.9 seconds per breath. The word in the middle flips between INHALE and EXHALE on a 1.3-cell lattice.',

  // ── HENRY ──
  'camera': 'The viewfinder is corner marks and rule-of-thirds guides on the card grid, the guides lighting every other dot. The shutter is one big red dot in a ring of 45 fine dots, and the icons are strokes of dots about a cell apart.',
  'fitness': 'The three activity rings hold 44, 35 and 26 dot sites, and each arc glides on a spring when its value changes. The week is seven columns of dots 6 cells apart, with today’s top 7 dots in red.',
  'system': 'Each usage bar is a row of 36 dot sites 3.9 cells apart, lit up to its share. The CPU row is red at 42%, the other three white. Labels use the 5×7 font on the card grid. Nothing moves.',
  'timer': 'The ring is 104 dot sites with a red arc at 38% that glides on a spring when it changes. The 12:48 is a 6×8 numeral face drawn as dot sites, and the stop button is a 5×5 square of big dots.',
  'weather': 'The card cycles through three cities, one every 6 seconds, and each new name and temperature decodes in over the old one. The cloud is three round lobes traced in dots 3.6 cells apart, stretched 1.3 times taller.',
  'messages': 'Each message is a rounded box of dot sites 2.2 cells apart, with 5×7 text on the card grid. Every 9 seconds the newest message retypes at 12 characters a second behind a cursor that blinks when it’s done.',
  'home-clock': 'The time is a 6×8 numeral face drawn as big dot sites, 4.3 cells apart across and 4.8 down. On each minute the changed digits flip like a split-flap board, column by column. The battery is 27 dots on a half ring.',
  'music': 'The album art is one function, a disc of scan lines on every other row with a hashed stipple under a bright ridge line. The scrubber is fine dots 1.65 cells apart, and its red knob glides on a spring.',

  // ── DEERFLOW 12 ──
  'bio-sensor': 'Two gauge rings share one centre: 53 dot sites outside, lit white for 420 of 800 lux, and 47 inside, red for 64% moisture. The leaf is an outline and stem traced in dots 2 cells apart. Nothing moves.',
  'word-play': 'The puzzle letters sit on a 2-cell lattice with a red blank between them, a line of dots 1.75 cells apart. The smiley is a dim disc on the card grid with dot-site eyes and a 128-degree arc for the mouth. Nothing moves.',
  'codex-tokens': 'The 12.4K is a hero on a 3-cell lattice. The requests are 20 columns of big dots 5 cells apart, each column toned by its height, with two in red. The +18% sits in a pill outline of fine dots. Nothing moves.',
  'device-overview': 'The gauge is 60 radial ticks, each four dots deep, toned by angle with a wedge of four red ticks. The 128 in the middle sits on a 2.1-cell lattice. It holds still.',
  'game-zone': 'The rocket is a hand-drawn sprite on a 2.4-cell lattice and the three aliens use a 1.6-cell lattice, each bobbing one cell on its own beat. Red laser bolts fall at 12 cells a second and loop.',
  'tesla-status': 'The car is a side-view outline traced in dot sites 2.1 cells apart, with two wheel rings of the same spacing and a red tail light made of small dots. The lock is a hand-drawn 9×12 sprite. Nothing moves.',
  'agent-status': 'THINKING is set on a 1.8-cell lattice above a ring of 30 dot sites with four red dots inside. The speech wave is 48 columns of mirrored dots that wobble with time, its burst on the left in red.',
  'entertainment': 'The record is seven rings of dot slots, 30 to 57 dots each, turning slowly in alternating directions while their radii pulse 2.5%. The speaker is a hand-drawn sprite and the play button sits in a red ring.',
  'pharma-track': 'The capsule is dot sites on a lattice 2.35 cells apart, turned 54 degrees with the pill, half red and half white. Finished steps are red discs of big dots on a 2-cell lattice with a white check cut through. Nothing moves.',
  'vision-ai': 'The cube is a wireframe of dot paths 2.4 cells apart, its back edges dimmer than the front. Corner brackets frame it on the card grid. The red REC dot blinks off briefly about every 2.1 seconds.',
  'medical-monitor': 'The ECG is three complexes traced in dot sites 2 cells apart, the middle R-wave in red. An 8-cell gap sweeps left to right every 2.8 seconds, like a bedside monitor’s pen. The readings sit on a 1.6-cell lattice.',
  'retail-analytics': 'The sales line is 25 points drawn as dots 3.3 cells apart, with a red ring on its peak. Every 3 seconds the line shifts one point left and the visitor count goes up by 2.',

  // ── SCOPE, GPU, HEAL, IR ──
  'scope-wave': 'The trace is dot sites spaced 2.5 cells along the waveform, over an 8×6 graticule that gives way where the trace crosses. It draws about 20 ms of the synth or mic, or a demo bass line when neither is playing.',
  'scope-spectrum': 'The spectrum is 32 log-spaced bands, each a column of 22 lattice dots 4 cells apart. Held peaks hang above in grey, and unlit sites stay as faint dots. Without live sound it draws a stand-in bass line.',
  'gpu-starfield': 'Six depth shells of hashed stars fly at you, each shell looping about every 17 seconds. The GPU evaluates the field 4 times finer than the card, so near stars glow as soft clusters of fine dots.',
  'gpu-hole': 'Every dot is a ray traced back past a Schwarzschild black hole, bent by the orbit equation of light, so the far side of the disc shows over the top and under the bottom, and light that went round the back makes a thin ring at the shadow. The gas coming toward you is brighter, and each ring of it orbits at its own speed, so the streaks shear. The GPU traces 4 rays per card dot each way; without WebGL2 the CPU traces one.',
  'gpu-plasma': 'Four sine waves interfere and fold into contour bands, and the bands drift with time. The GPU works out every dot on a grid 5.42 times finer than the card’s. Without WebGL2 the same program runs on the CPU at card pitch.',
  'heal-xray': 'A neural cellular automaton grows a lizard, and four panels on a 2-cell lattice show four of its hidden channels, positive in white and negative in grey. The 10-second loop wounds the head at 5 seconds and reseeds at 10.',
  'ir-ripple': 'Rings leave the centre of a 48×40 grid of sites on a 3-cell lattice, one new ring about every 1.3 seconds, and fade at the rim. The field is a short text program, and a red dot marks the centre.',

  // ── MOSAIC ──
  'codex-usage': 'The 2,842 is a hero number on a lattice of 2.3 cells per dot. The chart is 16 bars of free dot sites, each two columns wide, with the used share in red over the grey total. Nothing moves.',
  'henry-sleep': 'The 8:07 is hero digits on a lattice of 2 cells per dot. The sleep chart is three stage bands filled with big dots on one shared 2-cell lattice, so the blocks line up. It’s static.',
  'fitness-rings': 'The three goal rings are 58, 41 and 39 dot sites, each lit in an arc as far as its value. The small icons are hand-drawn sprites, and the trend line is a path of dots over a dim red wash.',
  'thermal-monitor': 'The mug is a heat field worked out once per cell, with dot size following the heat and no size steps. The hottest red dots dither into white toward the core. The scale bar is two columns of dot sites. Nothing moves.',
  'ai-assistant': 'The greeting is hero text on a lattice of 1.2 cells per dot. Each suggestion pill is a rounded outline of dot sites 2.2 cells apart. The send button is a red disc on a 2-cell lattice, its white arrow on the same sites.',
  'ev-charge': 'The 78 is hero digits on a lattice of 3 cells per dot. The black sedan is a shaded field lit by one work lamp off the top right, with a 5-cell bevel on every edge, split into four tones. Nothing moves.',
  'mini-game': 'The invaders are hand-drawn sprites on a lattice of 1.25 cells per dot, swaying 2 cells side to side. The ship sits on a 1.3-cell lattice, and its shot climbs 18 cells a second, looping every 22 cells.',
  'vision-camera': 'The desk is one shaded field under a lamp at the upper left, split into four tones. Bright objects get a 1-cell empty moat, and the solid ones cast a short shadow down and right. Each detection is four 4-cell corner brackets.',
  'deerflow-agent': 'The deer head is a hand-drawn sprite on a 1.8-cell lattice inside two rings of 40 and 32 dot sites. A bright sweep circles the rings every 5.2 seconds. The dots after RUNNING AGENT tick up twice a second.',

  // ── LEVELS ──
  'lv-scores': 'The 12800 is condensed hero digits on a 2-cell lattice, and the table rows sit on a 1.3-cell lattice that fades row by row. Every 6 seconds your red initials, KAI, type back in one letter each half second.',
  'lv-title': 'HIVE is smooth hero letters on a lattice of 2.5 cells per dot. The floor is a ray-cast grid that fades into fog at the horizon and scrolls toward you. PUSH START blinks on for 0.8 of every 1.2 seconds.',
  'lv-over': 'GAME OVER is smooth hero letters on a 2-cell lattice above a ray-cast floor grid that drifts away from you. The red countdown is one digit on a 1.3-cell lattice that drops by one each second and restarts at 9.',
  'lv-warren': 'The maze is 9×9 rooms carved by a seeded backtracker on a 3-cell lattice. The red player walks the shortest route at 5 dots a second, and its lantern lights the maze within 11 dots.',
  'lv-corridor': 'The stone hall is ray-cast one cell at a time, lit by flickering torches set 3.2 units apart and fogged with distance. The view walks forward 0.8 units a second, and the two red eyes blink every 5 seconds.',
  'lv-vault': 'The room is traced from boxes in an isometric view and worked out once per cell. Sun through one window leaves shadows of the crates and plinth. Nine dust motes drift down the beam, and the red gem sprite on a 1.3-cell lattice bobs one cell.',
  'lv-queen': 'The queen is a mirrored sprite on a lattice of 4 cells per dot, and her red eye lights the shell around it. The pupil follows your ship, and three columns of bullets fall at 20 cells a second.',
  'lv-void': 'The warp is 120 stars flying at you as streaks of dot sites that grow longer and brighter as they near, in three dot sizes by depth. The red hive waits at the centre inside a ring of 19 dim sites.',
  'lv-stack': 'The tower sits on a 6-cell lattice, 13 columns across, and greys row by row below the top. The camera climbs in whole cells, the stars at a quarter of its pace and the spires behind at half. The game steps at 60 Hz.',
  'lv-lander': 'The crater plain is a ray-cast floor, worked out once per cell, with each crater a bowl and a rim lit from the left. The lander is a shaded sprite on a 1.6-cell lattice, and its shadow tightens as it comes down.',
  'lv-surface': 'The far ridge scrolls 2 cells a second, the pines 6 and the ground 12, each in whole cells. The runner is a two-frame sprite on a 2-cell lattice that hops each crate. The moon is a lit sphere with two craters.',

  // ── DEPARTURES ──
  'service': 'Each line is a ring of 17 dot sites around its number, with the status on a 1.15-cell lattice. Every 9 seconds the board moves to the next of three status sets, and changed lines decode into their new text.',
  'departures': 'The four rows are text on a lattice of 1.3 cells per dot. Every 7 seconds the top train leaves and each row flaps to its new letters, 0.3 seconds after the row above. The list of eight trains loops.',
  'station-clock': 'Every tick and hand is a row of dot sites along a ray from the centre. It reads your clock: the red second hand sweeps the dial in 58.5 seconds, waits at 12, then the minute hand jumps with a small spring.',
  'line-map': 'The six stops are rings of 10 dot sites, 22 cells apart along a dotted track. The red train waits 1.4 seconds at each stop, then eases to the next, one hop every 4.5 seconds. The next stop’s name decodes into place.',
  'platform': 'The platform number is a condensed 8×14 hero digit with one dot every 4 cells. Every 8 seconds it flips between 3 and 5 like a split-flap drum, and a red dot blinks while it reads CHANGED.',
  'next-train': 'The minute digit is a condensed hero numeral on a 4-cell lattice that flips at each minute of a 4-minute loop. The bar below is 30 dot sites that drain one every 2 seconds, the leading dot in red.',

  // ── HEARTBEAT ──
  'hb-done': 'The blob is a core and six lobes summed as metaballs on a 3-cell lattice. On a 7-second loop it condenses into a check mark over 1.4 seconds, holds it, then relaxes back.',
  'hb-thinking': 'Six metaball buds float around a core on a 3-cell lattice, each shaded as its own sphere so they read apart. The cluster breathes once every 5 seconds and wanders 3 cells, and the timer counts up.',
  'hb-error': 'The metaball body sits on a 3-cell lattice. For half a second in every 1.5, bands of rows jump sideways by whole lattice cells 12 times a second, some drop out, and the body moves in quarter-second steps.',
  'hb-tool-running': 'A comet with a 10-dot tail circles a ring of 63 dot sites once every 8 seconds. The metaball body on its 3-cell lattice reaches a lobe toward the comet and turns its highlight to face it.',
  'hb-awaiting-approval': 'The red metaball body on a 3-cell lattice beats lub-dub 0.85 times a second, its radius swelling 18 percent. After each beat a ring of dot sites ripples 22 cells out past a dim resting ring and fades.',

  // ── LOCK ──
  'lock-notify': 'The inbox is two metaballs summed on a lattice of dot sites 3.6 cells apart, split by density into three dot sizes. Every 7 seconds a bud pinches off, turns into a red badge with a 2 drawn on its sites, then merges back.',
  'lock-hourglass': 'Each digit is a 6×8 numeral with one big dot per grain. On the minute the changed digits drain away and new grains fall in, whole after about 6 seconds. Then roughly one grain a second drops from the colon onto a 60-grain heap.',
  'lock-idle': 'The wallpaper is a Gray-Scott reaction-diffusion simulation on a 60×60 grid, cut to a round disc with dots 2.1 cells apart. Seeds grow into a labyrinth that keeps shifting, then it dims and regrows about every 3 minutes.',

  // ── DASH ──
  'dash-road': 'The lane lines are dot sites in perspective, one row every 2.5 cells, in three sizes by distance. The dashes roll with the metres driven on the board’s 30-second lap, the road bends through the turn, and the brake lights go red.',
  'dash-nav': 'The turn arrow is a 10×10 sprite on a lattice of 4.5 cells per dot, and the distance is smooth hero digits on a 1.8-cell lattice. It all follows the board’s 30-second drive loop, and a red dot marks your place on the leg.',
  'dash-power': 'The dial is a 240° arc of dot sites, lit between zero and a red needle of five sites. The kW reading comes from a physics model of a 2.1-tonne car on the board’s 30-second lap, with regen capped at 60 kW.',

  // ── LIVE ──
  'live-contribs': 'Each day of the last year is a dot site, 2.68 cells apart in columns of seven, sized and toned by its contribution level. Today is the red dot. The data is fetched every 30 minutes.',
  'live-now-playing': 'The cover is a sunset over the sea on 20×20 dot sites, 2.4 cells apart, seeded by the song title. The 10-band spectrum is two sines per band, stepped 12 times a second while a track plays.',
  'live-weather': 'The temperature is digits with one dot site per glyph pixel, 3 cells across and 4.3 down. The weather icon is an outline of dot sites. Live Open-Meteo data comes in every 10 minutes, and the numbers glide to new values.',

  // ── TYPE ──
  'type-morph': 'The words DOTS, 480 and FIELD sit on a lattice of 2.5 cells per dot. Each holds for 1.4 seconds, then its signed distance blends into the next word over 1.6 seconds, left columns first. A rail of 23 dot sites tracks the blend.',
  'type-kinetic': 'WAVE sits on a 2-cell lattice and rides a sine with a 1.8-second period while a weight wave chases it. BOUNCE, on a 1.5-cell lattice, hops letter by letter every 1.2 seconds. BREATHE blends between a thin and a bold weight over 4 seconds.',
  'type-flight': 'HELLO, WORLD and DOTS sit on a lattice of 2.5 cells per dot. After a 1.4-second hold, every lit dot of one word flies on a bowed path to a dot of the next, taking 1.3 seconds. The counter shows the dots in flight.',
  'type-marquee': 'Each LED is one dot on a 3-cell lattice, in a panel 23 rows tall. Two messages scroll through it at 7 and 4.5 LEDs a second, moving in quarter-LED steps, so part-lit LEDs carry the motion between whole cells.',

  // ── ALGORITHMS ──
  'algo-aggregate': 'Diffusion-limited aggregation grows frost from one grain: 4,000 random walkers stick where they touch, one grain per card cell. The trunk is oldest and dimmest, the tips brightest, and the 16 newest grains are red. It regrows every 18 seconds.',
  'algo-collapse': 'Wave Function Collapse ties a knot on a 15×12 grid of 9-cell tiles, picking from ten tile types. An undecided cell is one dot sized by how many tiles it could still be. Each 16-second loop solves for 10 seconds, holds, then unties.',
  'algo-attractor': 'One point hops 32,000 times through a Clifford map, and each cell counts its visits. The log of that count picks one of three tones. Two of the map’s numbers drift on 37- and 23-second sines, so the shape never repeats.',
  'algo-stipple': '2,400 dot sites find their own places over a hand-built moon with ten maria, fourteen craters and Tycho’s rays. Weighted Voronoi stippling relaxes them in 12 Lloyd steps. On a 14-second loop the dots hold, scatter back to random and settle again.',

  // ── SIM ──
  'sim-rd': 'A Gray-Scott reaction-diffusion simulation grows coral from 50 seeds on a 72×58 grid, each sim cell one dot on a 2-cell lattice. The pattern is lit from the upper left into three tone bands. It dissolves and regrows on a 13-second loop.',
  'sim-life': 'Conway’s Life runs on a 72×58 board, one cell per dot on a 2-cell lattice. A Gosper glider gun fires into a soup beside two pulsars, ten generations a second. Dead cells leave a fading trail, and the board reseeds every 24 seconds.',
  'sim-sand': 'Falling sand runs on a 72×58 grid, one grain per dot on a 2-cell lattice. The closed hourglass drains through a 3-cell neck in two tones of strata, and the lowest falling grain is red. It resets every 15 seconds.',

  // ── FRACTALS ──
  'fr-icon': 'A Field-Golubitsky map with eight-fold symmetry draws a rosette from one chaotic orbit. Its 200,000 steps are baked once into a density field of four tone bands. The red dot walks that orbit at three hops a second.',
  'fr-flame': 'Four contracting affine maps with a twist, picked at random, are played 150,000 times and binned into a density field. The red dot plays the same game live at four hops a second, with a faint dotted line back to where it jumped from.',
  'fr-popcorn': 'Pickover’s popcorn flow is stepped 40 times from each of 3,000 seeded starts, and the density of their paths is the picture, seen through a round port. One red grain rides a closed 43-step orbit at eight steps a second, a short trail behind it.',
  'fr-julia': 'A Julia set shaded by its smooth escape count fills most of the card. Its c walks just inside the Mandelbrot set’s main cardioid, one lap in 96 seconds. A small Mandelbrot map in the corner marks c in red.',
  'fr-trap': 'Each point of a Julia plane is shaded by how close its orbit passes a trap at the origin, so pearls repeat toward the set. One probe orbit, drawn as dots, drifts on a 40-second loop, its point nearest the trap in red.',

  // ── OLDSCHOOL ──
  'os-star': 'Every dot on a 2-cell lattice is a sample of a plane deformation: three straight-edged arms that narrow to a point, swept back and turning a full circle about every 18 seconds. Bright bands run outward along them, and the centre stays dark.',
  'os-bloom': 'A flower tunnel with five-petal depth lines is worked out once into a look-up table, four samples per dot on a 2-cell lattice. Each frame only scrolls the texture, back and forth along depth, so the petals breathe in and out.',

  // ── KINETIC ──
  'kt-type': 'KINETIC, the default word, is a 5×7 bitmap with each pixel one dot on a 3-cell lattice. Every 6.5 seconds it is backspaced and typed again, keys 0.1 to 0.2 seconds apart, with a red caret.',
  'kt-melt': 'The word is set in a 5×7 font, one font pixel per dot on the largest lattice of 2 to 5 cells that fits. On a 7-second loop the columns drip into a pool, middle letter first in red, then set back into letters.',
  'kt-scramble': 'Each letter of the word cycles through random letters and digits 16 times a second, then locks in place, left to right about 0.2 seconds apart. The next letter to lock is red. The loop is 5 seconds.',
  'kt-shatter': 'The word’s font pixels, one dot each on a coarse lattice, blow out from the middle and hang as dim dust. Then the letters fly home one after another, 0.25 seconds apart, red while in flight. One loop takes 7 seconds.',
  'kt-wave': 'A travelling sine 26 font pixels long bends the word column by column, whole lattice rows at a time, up to 3 rows. It swells in and out over a 6-second loop, and the letter on the highest crest is red.',

  // ── SURFACES ──
  'surface-glyph': 'The same one-minute timer goes through a simulator of a 25×25 round LED matrix, drawn as dot sites 5.2 cells apart. Its curated layout is a two-LED rim ring and 3×5 digits. Unlit LEDs show their lens, brighter where a neighbour’s glow lands.',
  'surface-browser': 'A one-minute countdown on the card’s own grid: a ring of 104 dot sites whose red arc is the time left, and M:SS in big dots. Every surface card reads the same board time, kept in step across tabs.',
  'surface-flipdisc': 'The one-minute timer drives a 28×14 flip-disc sign: 5×7 digits over a bar of the time left. A simulator flips the discs column by column with inertia, and each disc’s dot size shows its tilt in four steps.',

  // ── FACES ──
  'face-grump': 'A wide, boxy head lit as a halftone on dot sites 2.6 cells apart, the sun from the upper right by day and a dimmer moon at night. The brows are one row of dots slanted into a V. It blinks about every 7 seconds.',
  'face-bobble': 'A round crown on a small chin, lit as a halftone on dot sites 2.6 cells apart. One lid sits lower and the grin is pulled to one side. A tap springs the head at 1.5 wobbles a second until it settles.',

  // ── WATCH ──
  'watch-steps': 'A ring of dot sites fills toward an 8,000-step goal, led by a big red dot. The total is a hero number on a 1.5-cell lattice. Underneath, 24 columns of dots give each hour’s steps, from a seeded day model that follows the clock.',
  'watch-faces': 'Each of the eight faces draws its own layers here. Left alone it shows one for 4.5 seconds, starting on the moon, then dissolves into the next as each dot crosses over at its own hashed moment. A tap picks a face and holds it.',
  'watch-analog': 'The hands are rows of dot sites at the device’s time, and the seconds hand sweeps round with a red tip. The 12, 3, 6 and 9 are hero numerals on a 1.3-cell lattice, inside a track of 48 minute dots.',
  'watch-moon': 'The moon is a disc of dot sites 3.3 cells apart, split into lit, mare and dark for today’s phase, worked out from the date with Meeus’s formulas. A ring of 30 sites tracks the lunation, today in red.',
  'watch-digital': 'Hours over minutes are hero digits on a lattice of 3.5 cells per dot, set from the device clock. Sixty dot sites run round the squircle edge, one per second: the current one big and red, the quarters a size up.',
  'watch-complications': 'The time is a hero number on a 1.5-cell lattice above four round dials, each a ring of dot sites: battery, pulse, outside temperature and a small moon. The pulse and temperature come from small day models, and the red dot beats with the pulse.',
  'watch-sun': 'A 24-hour dial of 96 dot sites puts noon at the top and lights the hours between London’s sunrise and sunset. The red sun sits at the current hour, and the rise and set times are hero digits on a 1.2-cell lattice.',

  // ── WORKSHOP ──
  'mat-frost': 'One snowflake a day grows by Reiter’s automaton, picked by the date from 13 vetted settings. Its cells are dots on a hex lattice with a 1.85-cell pitch. It grows over 9 seconds, and the cells freezing now are red.',
  'mat-ferro': 'The dish is a height field lit as a mirror, so each dot is what the black liquid reflects. Past the critical field, spikes rise on a hexagonal lattice 12 cells apart, tallest over the magnet. The meter is red while the magnet is on.',
  'mat-fold': 'A sheet folds into a paper glider along five straight creases, one mountain and four valleys, then unfolds, on a loop of about 15 seconds. Each facet is lit by the board light through its normal. The crease folding now is red.',

  // ── MOTION ──
  'mo-voice': 'Each icon is a hand-made 11×11 bitmap on a 3-cell pitch: play has 57 dots, pause 66 and replay 48. At each change the dots pair up for the least total squared distance, and the farthest leave first. The waveform has 23 bars, and the one playing now is red.',

  // ── POND ──
  'pond-waterfall': 'Each pixel is one card cell, 144 across and 132 down. The rocks are stacked rounded stones. Streaks slide down the fall 8, 10 and 14 dots a frame, and four foam drawings take turns. The loop is 8 frames of 100 ms.',
  'pond-maple': 'Each pixel of the picture is one card cell, 129 across and 132 down, in its own 48 colours. The three koi are cut out and swim at 1.6 to 3 cells a second; each shadow is the same body moved down and right, a shade darker.',
  'pond-maple-mono': 'The same 129 by 132 picture, each colour on an eight-step ladder of grey tone and dot size by its lightness. The koi’s red and the maple’s red leaves take the accent, and a koi’s pale body draws white.',
  'pond-flow': 'Flow-Lenia on a 64 × 64 grid. Ring kernels score every cell, and the mass flows toward higher scores, so none is lost. A dot’s size is its cell’s mass. A still rock keeps the pairs apart, and at the loop’s end the mass flows back, which parts each pair.',
  // ── MIRROR ──
  'mirror-pond': 'The koi card’s scene in 36×33 glyph tiles. With the camera on, each frame becomes a 48×44 grid of 3×3 cells, and optical flow finds which way it moved; up to 3 ripples a frame follow. Until then, a dotted hand and rings show where it will stir.',

  // ── SQUARES ──
  'sq-blocks': 'Voronoi regions of up to 14 drifting seeds fill a 48×40 grid of square cells on a 3-cell lattice, each region one joined block. Half of the 24-second loop measures distance in squares, half in diamonds. The newest region is red.',
  'sq-quads': 'A portrait starts as one square, and the square with the worst error splits into four, 400 times over. Each quad is one joined square on a 2-cell lattice, toned by its mean brightness. The splits grow over 12 seconds, the newest four in red.',
  'sq-gameboy': 'A 72×64 four-shade LCD draws each pixel as a square cell on a 2-cell lattice. The device time is the 5×7 font at three times size, above a two-frame walker and parallax hills. Its colon is red and blinks on and off each second.',
  'sq-lines': 'A portrait is drawn as 36 lines of 1×3 cells, each cell’s height set by the brightness, so a line reads as one stroke that swells and thins. Under it, 42 bars show the line being scanned, the peak bar in red.',
  'sq-truchet': 'Carlson’s multi-scale Truchet tiles sit on a 2-cell lattice: six 24-cell tiles, some split into 12s and 6s, the colour flipping at each level. Tiles go down one by one over 12 seconds, and the one being placed is red.',
  'sq-stitch': 'The alphabet is sewn in cross stitches on a 3-cell lattice, inside a border that Wave Function Collapse lays out. The needle works one stitch at a time on a 30-second loop, and the live stitch is red.',
  'sq-stack': 'A falling-blocks game plays itself in a 10×18 well of square cells on a 6-cell lattice, one piece every half second, using El-Ashi’s weights. Each settled piece fuses into one shape. The falling piece is red.',

  // ── DESK ──
  'desk-typewriter': 'The letters on the paper are the 5×7 font, one cell per font dot, and the carriage moves them 6 cells a letter. The typebar basket is 11 bars of 5 dot sites each, all aimed at the type guide. Each key is a ring of dot sites.',
  // ── CHARTS ──
  'chart-sankey': 'Each ribbon is a filled band of card dots that keeps its width through an S-curve: 0.056 cells per kWh, at least 1.6 cells. Where ribbons cross, the top one stays whole and the lower one leaves a gap. Nodes are solid bars; pulses run 12 cells a second.',
}

/** The card's "How it’s made" line, or undefined for a card that has none yet. */
export const madeLine = (id: string): string | undefined => (Object.hasOwn(cardMade, id) ? cardMade[id] : undefined)
