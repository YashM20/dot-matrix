# Make your first card

<!-- VISUAL: kind=card · what=level-03 · notice=the first card on the MAKE canvas, ready to pick apart layer by layer -->

Click MAKE in the top bar, or open `?make` in your browser. You get an infinite canvas covered in faint dots, with three cards already on it: the Level 03 meter, the Afterlight photo and a ripple program.

The tool group sits at the top left with six tools: Move (`V`), Hand (`H`), Frame (`F`), Draw (`B`), Text (`T`) and Code (`C`).

The left panel has two tabs, LAYERS and ASSETS. The right panel has four: DESIGN, ANIMATE, CODE and EXPORT.

## Make a blank frame

<!-- VISUAL: kind=steps · what=frame-tool · notice=a click drops a 144 × 144 cell tile, a drag sizes the frame in whole cells -->

1. Press `F` to pick the Frame tool.
2. Click once on the canvas to drop a square tile 144 cells wide and 144 cells tall.
3. Or drag a box to choose the size yourself. A dragged frame's size snaps to whole cells, and each cell is 2.25 px across at 100% zoom.
4. The editor selects the new frame and switches back to the Move tool.

The FRAME section of the DESIGN tab shows the frame's NAME, its X and Y position, a SIZE menu of preset grids, and its COLS and ROWS. Type new numbers into any of them to move or resize the card. COLS and ROWS go from 8 to 512.

## Add a live field layer

<!-- VISUAL: kind=card · what=ir-ripple · notice=rings of dots leave the center and fade toward the card edge on a 3× lattice -->

Press `C` to pick the Code tool, then click inside your frame. The editor adds a code layer to the card and opens the CODE tab on the right. The `+ CODE LAYER` button in the DESIGN and CODE tabs does the same thing.

The new layer is already running. Under a comment line, its program is one expression:

```
.5 + .5 * sin(u * 12 + v * 4 - t * 2)
```

It draws diagonal bands that slide across the card. The editor compiles the program into a function of `u`, `v` and `t`. `u` goes from 0 at the left edge to 1 at the right edge, `v` from 0 at the top to 1 at the bottom, and `t` counts seconds. Every dot takes its brightness from this formula. A new code layer sits on a 2× lattice, so each of its dots covers two cells each way.

If you click empty canvas with the Code tool instead, you get a new frame running the ripple example above. The [Field IR cookbook](field-ir-cookbook.md) has more programs to paste in.

## Set tone and dot shape

<!-- VISUAL: kind=diagram · what=quantize · notice=drag roundness from 0 to 1 and watch the dots go from circles to near squares, then change the step count -->

Click your frame in the layer list and look at the DOTS section of the DESIGN tab.

The ROUNDNESS slider changes the dot shape. The engine draws each dot as a superellipse with exponent n = 2 + 30r², and the slider shows n as you drag. At 0 the dots are circles. A new frame starts at 0.1, which gives n = 2.3: a circle with slightly flattened sides. At 1 the exponent is 32 and the dots look square.

The sampler rounds smooth values into a few dot sizes. The QUANTIZE slider sets how many, and it defaults to 5. It sits in the "Dot size & texture" fold under DOT SIZE and DENSITY.

Click your code layer to pick its tone. There are seven: `auto`, `value`, `mid`, `idle`, `faint`, `active` and `activeDim`. A new code layer starts on `auto`. `active` paints dots in the accent color, Signal Red (`#FF3B30`) by default, and `activeDim` is its darker partner. Use the accent for one thing per card.

## Edit directly on the canvas

<!-- VISUAL: kind=steps · what=canvas-handles · notice=corner handles, the red sweep handle on a ring, and the quick bar with TONE and the lattice buttons -->

1. Press `V` to switch back to the Move tool and click your frame. Handles appear at the four corners.
2. Drag a corner to resize the card in whole cell steps, from 8 to 512 cells a side. When you drag the top or left corner, text layers and placed dots shift with it so they stay put on screen.
3. Click directly on lit dots to select a layer. A selected ring layer gets handles on the circle itself: drag the radius handle to change its size, and drag the red sweep handle to change the arc length. The sweep snaps to the ring's own dots.
4. Use the quick bar that floats above the selected layer. Tap `TONE` to step to the next tone (hold Shift for the one before). The `−` and `+` buttons on either side of the lattice number make the dot spacing finer or coarser.

A coarser lattice places bigger dots further apart, like the displays on real lab gear. Every quick bar change is one undo step.

## Type text in place

<!-- VISUAL: kind=steps · what=text-tool · notice=5 × 7 glyphs drawn on a 2× lattice with a red caret between letters -->

1. Press `T` to pick the Text tool.
2. Click inside your frame. A new text layer appears with the word TEXT selected, so your first key replaces it.
3. Type. An invisible input catches your keys, and the letters appear on the card as you go.
4. Press Enter or click somewhere else when you are done. Press Escape to cancel.

The letters are drawn in dots with the 5 by 7 hardware font on a 2× lattice. Text turns to uppercase and stops at 64 characters. A thin red caret marks where you are typing, and a click inside the text moves it. The whole edit, from the new layer to the last letter, is one undo step. Double-click a text layer later, or press Enter with it selected, to type into it again.

## Share your card as a link

<!-- VISUAL: kind=steps · what=share-link · notice=the SHARE button and the EXPORT link panel with its packed d= payload -->

1. Select the frames you want to share, or nothing for the whole canvas.
2. Click `SHARE` near the right end of the top bar.
3. Paste the link into another tab to test it. The site unpacks it and adds the cards to the canvas, with their layers, programs and animation timeline.

The editor turns the cards into JSON, compresses it with DEFLATE and writes the result as base64 in the link's query string (`?make&d=...`). The packed part can be up to 12,000 characters. If your cards need more, there is no link, and the EXPORT tab opens with a note saying how long it would have been. With a single code layer selected, SHARE makes a shorter program link instead, which carries only the code, grid, lattice and tone.

The link is copied to your clipboard. If the browser won't allow that, the EXPORT tab opens on LINK so you can copy it by hand.

## Build cards on a phone

<!-- VISUAL: kind=steps · what=phone-layout · notice=44 px touch targets, the dock with tool buttons, and the sheet at the 60% detent -->

On a phone, MAKE is in the bottom tab bar, and the canvas fills the screen. A small top bar holds a back button (when there is somewhere to go back to), the card name, undo, redo, the zoom level, a share button and a `+` button to insert from assets.

A floating dock sits at the bottom. The layers button is on the left, the tool buttons (`V`, `F`, `B`, `T`, `C`) are in the middle, and the inspector button is on the right. The Hand tool stays off the dock, since one finger on empty canvas already pans. Every button is at least 44 pixels across. Pinch with two fingers to zoom.

Tap the inspector button to open the bottom sheet. It has three heights: 36%, 60% and 90% of the screen. Drag or tap the handle at the top to change it. The editor remembers the height you pick for each panel and tab, and the CODE tab opens at 90% the first time.

## Use mobile selection and gestures

<!-- VISUAL: kind=steps · what=phone-gestures · notice=the selection bar above the dock, the long press menu and the system share sheet -->

The selection bar sits just above the dock with seven buttons: `SELECT`, `ALL`, `DUP`, `GROUP`, `COPY`, `PASTE` and `DEL`. `GROUP` turns into `UNGRP` when the selection is already a group. Tap `SELECT` to turn on multi-select: each tap then adds a card to the selection or removes it, and a drag on empty canvas draws a selection box instead of panning.

1. With the Move tool, hold your finger still on a card for half a second (500 ms).
2. A menu opens at your finger with six commands: `DUPLICATE`, `FORWARD`, `BACKWARD`, `TO FRONT`, `TO BACK` and `DELETE`.
3. Pick one. Each command is a single undo step.

To share from your phone, tap the share button in the top bar. If the browser supports `navigator.share`, your phone's own share sheet opens, so you can send the link to Messages, Mail or AirDrop. If it doesn't, the link is copied to the clipboard instead.
