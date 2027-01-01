/**
 * The card page's "Try" line (#540 Phase B item 8): what a visitor can do to an interactive card, one plain line a
 * card, written by hand from the card's own pointer and keyboard code (its `controls`, `keys` and `typing`). The card
 * page shows it first in the facts table (`CardFacts`, src/components/widget/WidgetPage.tsx) and the static block
 * mirrors it (`scripts/site/seo-html.ts`), both from this file. `scripts/verify/card-try.ts` checks that every card
 * with controls, held keys or a text field has a line and that no line names a card that is gone. Loads with the card
 * page, never in the first load. Visitor text: docs/WRITING.md, `scripts/site/prose-lint.ts`.
 */
export const cardTry: Readonly<Record<string, string>> = {
  // ── COMPONENTS ──
  'ui-toggle': 'Tap either switch to flip it. They start in opposite states, one on and one off. With the keyboard, Tab to a switch and press Space or Enter.',
  'ui-pill': 'Press the Action pill or the red Destructive one. A pill drops one brightness step while you hold it, glows on hover and gets a marching outline when it has focus.',
  'ui-slider': 'Drag either rail, or tap a spot on it, to move its knob. Each rail snaps to 30 steps and the lower one fills in red. The arrow keys move a focused knob.',
  'ui-icon-button': 'Tap the plus, the heart or the three dots. The heart is a toggle and fills in while it is on. The other two spring back when you let go.',
  'ui-segmented': 'Tap LOW, MID or HIGH to set the fan speed, and the knob moves to that stop. With the keyboard, the arrow keys step through the three stops and wrap around.',
  'ui-stepped-slider': 'Drag along the rail and the knob snaps to the big detent dots. The number above shows the level, from 0 to 8. The arrow keys step it one detent at a time.',
  'ui-knob': 'Press the knob and drag right or up to turn the gain up, left or down to turn it down. The arc lights along the track and the readout shows 0 to 100.',
  'ui-stepper': 'Tap the right half to add a guest and the left half to take one away, from 0 to 20. A button at its limit dims. The arrow keys work too.',
  'ui-check': 'Tap the NOTIFY row to tick or clear the box. Below it, tap DAILY or WEEKLY to move the radio dot. Space toggles the box and the arrow keys pick the period.',
  'ui-tabs': 'Tap DAY, WEEK or YEAR. The rule under the chosen tab thickens and the bar chart below switches to that range. The arrow keys move between tabs.',
  'ui-progress': 'Drag along the rail or tap a spot on it to set the sync progress. The percentage and the GB count of 3.2 GB follow the red head.',
  'ui-loaders': 'Tap the row to stop the three loaders and tap again to start them. The spinner, the bounce and the pulse all park when they stop. Space or Enter does the same.',
  'ui-keypad': 'Press any of the twelve keys. The key dims while you hold it and a ring of dots ripples out from it. Tab to a key and press Space or Enter to do the same.',
  'ui-text-field': 'Tap the right half of the field to type the next letter of DOT/480 NODE and the left half to delete one. The counter under it counts the letters up to 12.',
  'ui-chips': 'Tap any of the four filter chips to switch it on or off. The count in the corner says how many are active. Space or Enter flips a focused chip.',
  'ui-toast': 'Tap the × on the newest toast. It slides out to the right and the older toast rises into its place. Tap the × again to bring the toast back.',
  'ui-range': 'Drag the upper pin to set the top of the price range and the lower pin to set the bottom. A dragged pin stops at the other one. Up and Down switch pins, Left and Right move one.',
  'ui-select': 'Tap the box to open the list of units, then tap one to pick it and close the list. The big number shows 100 km/h in that unit. The arrow keys change the unit too.',
  'ui-date': 'Tap or drag across the days to move the ring. The arrows at the top step through the months of 2026. The arrow keys move the ring one day at a time.',

  // ── INSTRUMENT ──
  'inst-cutoff': 'Press the knob and drag right or up to open the filter, left or down to close it. It clicks through 25 detents and reads out in Hz. On the board, turn SOUND on to hear it.',
  'inst-resonance': 'Press the knob and drag right or up to add resonance, left or down to take it away. It clicks through 25 detents from 0 to 100%. On the board, turn SOUND on to hear it.',
  'inst-attack': 'Press the knob and drag right or up for a slower attack, so notes fade in. It clicks through 25 detents and reads out in ms or seconds. On the board, turn SOUND on to hear it.',
  'inst-release': 'Press the knob and drag right or up for a longer release, so notes ring on after they end. It clicks through 25 detents. On the board, turn SOUND on to hear it.',
  'inst-level': 'Drag the gain caps up or down beside the meters, or use the arrow keys. The stereo meter bounces to the sequencer’s beat and its peak marks hold for a beat before they fall.',
  'inst-xy': 'Press the pad and drag to pin the red dot under your finger. Let go and it circles that point again on a looping path. On the board with SOUND on, the pad moves the filter.',
  'inst-transport': 'Tap the top or bottom half of the tempo to change it by 1 BPM, from 40 to 240. Pick REC, PLAY or STOP below it, and tap SOUND to start the synth and drums.',
  'inst-sequencer': 'Tap any of the 16 steps to switch it on or off. The red playhead walks the grid at the tempo, and a lit step flashes red as it passes.',
  'inst-crank': 'Grab the handle and turn the wheel. One turn is 24 ticks and the counter adds them up, clockwise counting up. With SOUND on, turning fast bends the pitch like scrubbing tape.',

  // ── DASH ──
  'dash-speed': 'Drag round the dial or tap a point on its scale to set the speed, from 0 to 160 km/h, and the red needle eases there. Your first touch stops the demo drive.',
  'dash-range': 'Drag round the horseshoe or tap a point on it to set the battery charge. The range estimate in the middle follows it, and it drops when the car goes faster.',
  'dash-battery': 'Drag across the pack to set the charge in 12 steps, and tap PLUG to plug in. While it charges, a red front sweeps up over the empty cells again and again.',
  'dash-gear': 'Tap P, R, N or D, or use the arrow keys, and the selector ring glides to that gear. Park holds the car at 0, Reverse tops out at 20 km/h, Neutral coasts and Drive runs at the speed you set.',
  'dash-signals': 'Tap the left or right arrow to signal and the middle to cancel. The hazard button flashes both arrows and the red triangle. Both blink on the same clock as the rest of the board.',
  'dash-drive': 'Tap the AUTO switch to stop or start the 30-second demo lap. Any control on the dash board also stops the lap, and this switch starts it again.',

  // ── LIGHT ──
  'light-torch': 'Move the pointer over the card and it becomes a torch over the power button. The slopes facing it light up. Leave the card and the torch circles slowly again. The arrow keys steer it too.',
  'light-gloss': 'Hold the pointer over the black lacquer ball to light it with a torch, and the hard white highlight moves with you. Off the card, the sun of the current hour lights it.',
  'light-metal': 'Hold the pointer over the metal ball to shine a torch on it and watch its reflections move. Off the card, the light is the sun of the current hour.',
  'light-fabric': 'Move the pointer over the velvet ball to light it with a torch. The lit side grows bigger dots and the shadow side keeps its dithered weave. Off the card, the sun of the hour lights it.',
  'light-sector': 'Drag the boat round the bay, or use the arrow keys. Steer it into the red arc over the shoal and the lamp glows red, as the boat would see it. Tap the lantern or press Enter for the next flash pattern.',

  // ── CHARTS ── (every chart: a two-stop data-set switch in the label row and a readout slider over the plot)
  'chart-bar': 'Hover or tap a column to read that month in red, or Tab to the plot and step months with the arrow keys. Tap 2025 or 2026 at the top and the columns morph to the other year.',
  'chart-line': 'Move along the line and the red readout snaps to the nearest hour. Tap MON or SUN in the label row and the line morphs to the other day. The arrow keys step hour by hour.',
  'chart-area': 'Tap SUN or CLOUD in the label row and the filled area morphs between a sunny and a cloudy day. Hover or drag across the plot to read the output at any hour.',
  'chart-donut': 'Point at a segment of the ring and it steps out in red with its share. Tap PHONE or PC in the label row to morph to the other device. The arrow keys step the segments.',
  'chart-heatmap': 'Hover, drag or tap a square to read its count of commits. Tap THIS or LAST in the label row to switch weeks, and the squares grow or shrink to the new counts.',
  'chart-spark': 'Hover or drag across the sparklines to read all three gauges at the same minute. Tap WEB or DB in the label row to switch servers. The arrow keys step the minutes.',
  'chart-candle': 'Hover or tap a candle to read that day’s close, high and low. Tap MAY or JUN in the label row to switch months. The arrow keys step through the twenty days.',
  'chart-galton': 'Tap the board to drop a red ball and watch its path light the pegs. Hold to pour, and drag sideways to tilt the board so the bell leans. Hover a bin to read its count. Enter drops and a held Space pours.',
  'chart-sankey': 'Hover or tap a node to light its ribbons and read its kWh. Its name lights up and its pulses turn red. Tap JAN or JUL in the label row to switch months, or step through the seven nodes with the arrow keys.',

  // ── MOTION ── (every card is one replay button: a tap, a click or Enter restarts its loop)
  'mo-spinner': 'Tap anywhere on the card, or Tab to it and press Enter, to start the spinner again from its first frame and watch the arc close into a ring with a check.',
  'mo-bounce': 'Tap anywhere on the card, or press Enter on it, to restart the bounce. Watch the three dots hop in a wave while their shadows shrink under them.',
  'mo-scan': 'Tap the card, or press Enter on it, to start the scan over. The light sweeps the columns again and finds the devices one pass at a time.',
  'mo-progress': 'Tap the card, or press Enter on it, to restart the upload. The sixteen blocks fill again at their uneven pace, with the block filling now in red.',
  'mo-wait': 'Tap the card, or press Enter on it, to run the update check again. The two bars chase along the rail until the check ends and the rail fills.',
  'mo-ring': 'Tap the card, or press Enter on it, to restart the backup. The ring fills again with its percentage in the middle, then winds back.',
  'mo-skeleton': 'Tap the card, or press Enter on it, to reload the post. The placeholder dots shimmer three times again before the real post replaces them.',
  'mo-toast': 'Tap the card, or press Enter on it, to press SAVE again. The success and warning toasts rise in, then the red error toast shakes.',
  'mo-pull': 'Tap the card, or press Enter on it, to pull the chat list down again. Let the loop run to see the ring spin and the new chat arrive.',
  'mo-typing': 'Tap the card, or press Enter on it, to start the exchange again. The three dots wave while the other side types, then the bubble opens into the reply.',
  'mo-send': 'Tap the card, or press Enter on it, to send the reply again. Watch it fly into a bubble and step through sending, sent and read.',
  'mo-voice': 'Tap the card, or press Enter on it, to play the note again. Watch the play icon’s dots fly into pause, gather into replay at the end, then settle back into play.',

  // ── POND ── (the whole pond is one press target: Enter or Space kicks it, and on touch a sideways drag or a hold grabs it)
  'pond-koi': 'Tap the water to drop food and the nearby koi startle, then come to eat. Hold a press to lure them, or keep the pointer still to make them curious. DOTS and TYPE in the label row switch the glyphs.',
  'pond-jelly': 'Tap the pond and all three jellies pulse at once. Move the pointer through the water to push them around. Enter or Space pulses them too.',
  'pond-slime': 'Tap a red food dot to take it away, or tap open ground to add one. Hold a press to lay down salt the slime keeps away from. Watch the network re-route between the food.',
  'pond-fireflies': 'Tap the meadow and the fireflies near your finger flash at once. Hold a press to carry a lantern that flashes once a second, and the flies near it fall into its rhythm. Hovering scatters them.',
  'pond-murmur': 'Move the cursor and you are the falcon, so the starlings flee from it. Click to swoop. On a phone, tap to swoop and hold a drag to steer the falcon.',
  'pond-terrarium': 'Tap the floor to drop a crumb and watch the ants lay a trail to it. Hold a press to light a lamp the ants keep away from.',
  'pond-marble': 'Tap the water to drop ink, and the newest drop is the red one. Drag across it to comb the ink into curls. Your ink fades back 6 seconds after you stop.',
  'pond-plankton': 'Tap a creature to burst it into loose dots and watch it pull itself back together. Drag through the dish to push the water.',
  'pond-turing': 'Tap the fish’s body to scratch a patch of its skin clean. Watch the spots around the patch split in two and fill the gap.',
  'pond-flow': 'Tap the tank to drop a red blob of 40 more mass, and watch a creature take it in. The number at the top is the total. A few seconds after you stop, the tank settles back. Drag to push the water.',

  // ── PHYSICS ── (the card is one press target: Enter or Space kicks it, and on touch a sideways drag or a hold grabs it)
  'phys-splash': 'Swipe the pointer through the word to knock its dots loose. The dots in flight show red, then they settle and stream back home. Splash every dot and the next word forms.',
  'phys-ink': 'Move the pointer through the water to stir it, and press to drop more ink. Each drop sinks and curls into a mushroom-shaped vortex.',
  'phys-flag': 'Press on the flag to grab the cloth and pull it around while the wind keeps gusting. Let go and it waves on its six rings again.',
  'phys-jelly': 'Poke the jelly with the pointer to make it wobble. Press and drag to grab it and stretch it, then let go and it springs back.',
  'phys-pit': 'Press on a dot to grab it, then fling it and let go: it flies off at the speed of your hand. Enter or Space throws one for you.',
  'phys-tunnel': 'Drag up or down to tilt the wing, or use the arrow keys. Past the stall angle the flow tears off the top and STALL shows in red. Tap, Space or Enter puffs smoke.',

  // ── FACES ── (the eyes follow the pointer; a tap, Enter or Space sets off the face’s reaction)
  'face-calm': 'Move the pointer around and the eyes follow it. Tap the face, or press Enter on it, and it winks and blushes red for a moment.',
  'face-curious': 'Move the pointer and the face tilts its head to watch you. Tap it, or press Enter on it, and it looks surprised.',
  'face-sleepy': 'Tap the face, or press Enter on it, and it jolts awake and yawns. At night it falls asleep, and a tap wakes it for a few seconds.',
  'face-pip': 'Move the pointer and Pip’s big eyes follow it. Tap Pip, or press Enter, and the bear laughs.',
  'face-grump': 'Move the pointer and Grump watches you from the corner of its eye. Tap it, or press Enter, and it scowls and turns away, then peeks back.',
  'face-bobble': 'Move the pointer and Bobble cocks its whole head to follow it. Tap it, or press Enter, and the head wobbles on its spring and the eyes roll.',

  // ── ARCADE ── (each game plays itself until your first press; best scores stay on this device)
  'arc-knock': 'Listen while the machine knocks a bar round the ring of eight pads. When the middle says YOU, press the card, Space or Enter on each beat to knock the pattern back.',
  'arc-hopline': 'Tap, click, or press Space or Enter to hop the red runner to the other rail. Time each hop to clear the breaks and posts as the track scrolls past.',
  'arc-poise': 'Tap the left or right half of the card, or press the arrow keys, to drop the red weight on that pan. Keep the beam from tipping. Three weights alike on a pan vanish.',
  'arc-pinball': 'Press the left half of the card for the left flipper and the right half for the right one. Hold the bottom right corner to pull the plunger and let go to launch. On this page, Z and M flip and Space pulls.',

  // ── HENRY, AUDIO, HEARTBEAT, IR, LOCK ──
  'settings': 'Tap the BLUETOOTH or SOUND row to flip its switch. Each whole row is the target, so it is easy to hit on a phone. Tab to a row and press Space to flip it from the keyboard.',
  'radio': 'Press and hold the ring to talk. It lights while you hold it and READY turns to TALK. Let go to stop. Holding Space or Enter on it works too.',
  'hb-agent': 'Tap a stop on the switch, or use the arrow keys, to set the agent’s state: thinking, running a tool, awaiting approval, error or done. The organism eases into each state’s way of moving.',
  'ir-dial': 'Press the dial and drag right or up to fill more of the ring, left or down for less. The ring is a few lines of Field IR that compare each dot’s angle with the value.',
  'lock-longpress': 'Press and hold the padlock. The ring fills clockwise, and after 1.6 seconds the shackle swings open. Keep holding and the lock’s dots fly into the app it opens. Let go and they fly back.',

  // ── DEPARTURES, DESK, KINETIC ──
  'lift': 'Tap a floor to call the car, and your call lights red. Tap a number on the strip, or the car and then a floor, to send it there. Tap the indicator to open the doors. Here, keys 0 to 9 call a floor.',
  'desk-printer': 'Tap the paper or PRINT, or press Space or Enter, to print another receipt of your visit. Drag down on the paper, or tap TEAR, to tear it off. On this page, type a line and it prints in big letters.',
  'desk-calc': 'Tap a number, then + or -, and the machine prints it on the paper tape. TOTAL prints the sum in red and starts again from 0, and C clears. On this page the number keys, minus, equals and Backspace work too.',
  'desk-typewriter': 'Tap the keys, or press Space or Enter on one, to type. On this page your keyboard types too, and so does the text field. The back key moves the carriage back a letter and erases nothing. Pick RED at the top for red letters.',
  'desk-label': 'Drag round the wheel, or use the arrow keys on it, to pick a letter. Tap PUNCH, or press Space or Enter, to press it into the red tape. On this page, type a word to punch it letter by letter.',
  'kt-flap': 'Tap the top half of a module in the middle row for the next character and the bottom half for the one before. The arrow keys work too. Every card on the board takes the new word.',
  'kt-magnet': 'Hover or drag on the card and the red magnet follows your pointer, pulling the word’s dots toward it. With the keyboard, Tab to the card and move the magnet with the arrow keys.',
  'kt-crowd': 'Tap the left, middle or right of the stand to send a stadium wave from there. Tap the late fan with the red card to put them right. On this page, type a word and the crowd holds it up.',

  // ── LEVELS ──
  'lv-crest': 'Press the right half of the card for gas and the left half to brake or reverse. Drive over the hills without flipping or running out of fuel. On this page, Up or W is gas and Down or S brakes.',
  'lv-lock': 'Steer the reticle with the pointer. Hold on a drone to lock on and let go to fire, or tap a drone to mark it and tap again to fire. On this page, W A S D steer and Space holds the lock.',
  'lv-stack': 'Tap the card, or press Space or Enter, to drop the red row onto the tower. Line it up with the row below: anything past its ends falls off. Four perfect drops in a row win back a lost block.',
  'lv-lander': 'Each tap, or Space or Enter, fires the engine for about a quarter of a second and uses one step of fuel. Touch down on the pad slower than 14 to land, and the next drop starts higher.',

  // ── LIVE, MIRROR, MOSAIC, OPTICS, SCOPE ──
  'live-aurora': 'Drag or tap along the strip at the bottom to pick a 3-hour slot from the last three days, and the curtain eases to that Kp. The arrow keys step one slot at a time and End jumps back to now.',
  'mirror-camera': 'Tap the card to start your webcam and allow the camera when the browser asks. Your picture shows as halftone dots, bigger where it is brighter. Tap again to stop. Video stays on this device.',
  'mirror-shadow': 'Tap to start the webcam and your outline becomes a shadow on a lit wall. Move the pointer over the card, or tilt your phone, and the light and the shadow shift. Video stays on this device.',
  'mirror-pond': 'Tap CAMERA, allow it, and move a hand: the water ripples where you move and the koi dart the way you swept. Tap MIC and clap to splash it. Tap the water to feed the koi.',
  'mirror-conduct': 'Wave the pointer fast from side to side to flip the word. Hover to scatter the dots and press to gather them. Tap the bottom plate for HAND mode, where your hand on camera steers every card on the page.',
  'xray-belt': 'Hold the belt to stop it and drag to move it under your finger. Tap a flagged item in its red box to clear it. Space or Enter stops and starts the belt, the arrow keys step it, and CLEAR clears the newest flag.',
  'optics-finder': 'Drag sideways to rack the focus until the two halves of the circle line up and the red dot lights. Tap, Space or Enter fires the shutter and moves to the next scene. The arrow keys focus too.',
  'optics-darkroom': 'Drag over the tray or use the arrow keys to rock it: the print comes up faster and more evenly. Tap, Enter or Space lifts it out. Left in too long, it fogs. A frame you shoot in the viewfinder is printed next.',
  'scope-mic': 'Tap the card to listen to your microphone and allow it when the browser asks. The ring of rays moves with what it hears. The sound stays on the page and is never sent anywhere.',

  // ── FRAMES, HEAL, TREE, TYPE ──
  'frames-rain': 'Drag across the glass to wipe a streak through the fog, which heals back slowly. Tap the pane, or press Enter, to knock drops loose and send them sliding. The arrow keys move the wiper.',
  'frames-city': 'Drag sideways to pan along the night skyline. Tap a tower to switch its windows, or pick a tower with the arrow keys and press Enter.',
  'frames-snow': 'Drag across the scene to blow the snow: the flakes near your finger follow it. Tap the canopy, or press Enter, to make its lamps flicker out and come back. The arrow keys set the wind. Now and then the headlights of a car you never see swing across the snow.',
  'frames-crossing': 'Tap the scene, or press Space, to call a train: the lamps and bell start, the barrier drops and the train passes. Drag sideways, or use the arrow keys, to move the light from noon toward dusk.',
  'heal-mirror': 'Press and drag across the lizard to scratch part of it away, and watch every cell rebuild the body from its neighbours. With the keyboard, Tab to the card and scratch with the arrow keys.',
  'tree-timelines': 'Tap near a branch to split a new timeline from it. Up to four splits grow at once before the oldest is pruned. Hover to light the path down to the trunk. The arrow keys pick a tip and Enter splits there.',
  'type-axes': 'Press a knob and drag right or up to turn it up. One sets the weight, one the width and one the roundness of the dot letters, and the pangram changes as you turn.',
  'type-anything': 'Type up to 40 characters in the YOUR WORDS field on this page. A moment after you stop, the dots fly from the old words into yours, set in capitals.',

  // ── WATCH, WORKSHOP, WORLD ──
  'watch-faces': 'Left alone, the watch steps through its faces, starting on the moon. Tap its right half, or swipe toward it, for the next face and the left half for the one before, or use the arrow keys. The face you pick stays.',
  'watch-world': 'Tap a row to put that city’s time on the big clock, with its day and date. The arrow keys move between LOCAL, LONDON, NEW YORK, TOKYO and SYDNEY. A brighter dot marks daytime.',
  'mat-ice': 'Hover over the frosted window to breathe on it, or tap to breathe harder. The frost melts round the spot and freezes back from the edge once you move away.',
  'mat-ferro': 'Press and hold the dish to switch the magnet on under your finger. Spikes rise toward it and the red meter shows the field. Drag to move it and let go to drop it. Arrow keys move it, a held Space switches it on.',
  'mat-kintsugi': 'Tap the plate to strike it there. Cracks run out from the spot, the shards part and spring back, and the cracks fill with seams. Keep tapping to break the mended plate again.',
  'world-iss': 'Tap GLOBE or MAP in the label row, or use the arrow keys, to switch views. The globe turns toward the red ISS, and the map shows a whole orbit either side of it.',
  'world-quakes': 'Hover or tap the map to read the nearest earthquake in the readout below it. The arrow keys step from the newest quake to the oldest. The newest one is red.',
  'world-stars': 'Drag round the disc to turn the sky through the night; the time and date follow, and it turns back to now after a few seconds. Tap a star for its name. The arrow keys step an hour, Shift with the arrows a day.',
  'world-trail': 'Drag along the elevation profile to move the red hiker up the Yoshida Trail. Drag across the map to move the sun and watch the shadows on the cone. The arrow keys move either one.',
}

/** The card's "Try" line, or undefined for a card with nothing to do. */
export const tryLine = (id: string): string | undefined => (Object.hasOwn(cardTry, id) ? cardTry[id] : undefined)
