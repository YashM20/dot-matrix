# Field IR cookbook

<!-- VISUAL: kind=interactive · what=ir · notice=edit the program and the card follows; point at the card to move the sun -->

Field IR is the small math language behind the site's program cards. A program is one expression that gives each dot a brightness, and the result is clamped to 0 to 1. You get these inputs:

- `u` and `v`, the dot's position, from 0 to 1 across and down the card (`v` grows downward).
- `t`, the time in seconds.
- `pointer.x` and `pointer.y`, the pointer in the same units, both -1 when there is no pointer, and `pointer.down`, 1 while it is pressed.
- `data.NAME`, a value the card passes in. A name it doesn't pass reads 0.

You can name values with `let x = ...;`, compare with `<`, `==`, `!=` and the rest (true is 1, false is 0), raise to a power with `^`, and choose with `a ? b : c`.

The functions are `sin`, `cos`, `abs`, `floor`, `fract`, `sqrt`, `exp`, `sign`, `min`, `max`, `step`, `atan(y, x)`, `length(x, y)`, `hash(a, b)`, `clamp`, `mix`, `smoothstep`, and the distance shapes `sdCircle`, `sdBox` and `sdRing`. `PI` and `TAU` are built in.

There are also four noise functions: `noise(x, y, seed)`, `fbm(x, y, octaves, seed)`, `turb(x, y, octaves, seed)` and `voronoi(x, y, seed, mode)`.

A `for` loop folds a value over a range: `for i in 0..6 with sum = 0 { sum + i }` runs its body six times, with `i` from 0 to 5, and gives the last `sum`. A loop runs at most 64 times.

Every recipe below runs live on a 144 by 144 card with a 3× lattice, so the card has 48 dots across. Each one is a text box: change a number and the card follows. When a program has a typo, the card keeps drawing the last version that worked and the line under the box says what went wrong.

## Recipe 1: Expanding ripple

<!-- VISUAL: kind=interactive · what=program · notice=change 38 to pack more crests onto the card, or 5 to change the speed -->

```
let x = u - .5; let y = v - .5;
let d = length(x, y);
let w = .5 + .5 * sin(d * 38 - t * 5);
w * smoothstep(.7, .02, d)
```

This is a sine wave of the distance from the center, moving outward over time. 38 sets how many wave crests fit on the card. 5 sets how fast they travel. The `smoothstep(.7, .02, d)` fades the wave out before it reaches the edge of the card.

Bright rings start at the center and move outward. Near the edge their dots step down through the quantize sizes until they disappear.

## Recipe 2: Shifting plasma

<!-- VISUAL: kind=interactive · what=program · notice=organic contour bands drift across five dot sizes; change 1.6 to pack more bands in -->

```
let x = u * 7; let y = v * 7;
let s = sin(x + t) + sin(y * 1.3 - t * .7)
      + sin((x + y) * .7 + t * .5)
      + sin(length(x - 3.5, y - 3.5) * 1.8 - t);
.5 + .5 * sin(s * 1.6)
```

Four sine waves are added together, and the last line folds their sum into contour bands. The multiplier 7 scales the wave shapes up or down. The 1.6 in the last line sets how many bands fit in each swell.

In dots, this program draws islands of light that drift, split and merge. With the default 5 quantize steps, the smooth waves form stepped terraces with visible contour lines.

## Recipe 3: Nested dashed rings

<!-- VISUAL: kind=interactive · what=program · notice=four dashed orbits, each turning the other way from its neighbors -->

```
let x = u - .5; let y = v - .5;
let r = length(x, y) * 9; let a = atan(y, x) / TAU;
let band = floor(r);
let dir = band % 2 == 0 ? 1 : -1;
let dash = step(.4, fract((a + t * dir * (.06 + band * .012)) * (3 + band * 4)));
let ring = step(abs(fract(r) - .5), .2);
ring * dash * step(r, 4.6) * step(.7, r)
```

`band` numbers the rings from the center out, and `dir` flips with each one, so neighboring rings turn in opposite directions. Rings further out turn a little faster and carry more dashes.

The multiplier 9 sets how many circular tracks fit on the card. The `.4` in the dash step sets the gap between dashes, and `.06` sets the base rotation speed. In dots, the program draws crisp mechanical orbits.

## Recipe 4: Sweeping clock hand

<!-- VISUAL: kind=interactive · what=program · notice=a straight line of dots turns clockwise once a minute; change 60 to 10 for a fast sweep -->

```
let x = u - .5; let y = .5 - v;
let a = fract(atan(x, y) / TAU);
let hand = fract(t / 60);
let diff = abs(a - hand);
let beam = step(min(diff, 1 - diff), .015);
let r = length(x, y);
beam * step(r, .45) * step(.05, r)
```

The second line flips `v` so that y grows upward, and `atan(x, y)` measures the angle clockwise from 12 o'clock. 60 is the time for one turn, in seconds. `.015` sets the thickness of the hand, and `.45` sets its length.

The result is a straight needle sweeping round the dial, lighting dots in order as it passes over them.

## Recipe 5: Falling rain

<!-- VISUAL: kind=interactive · what=program · notice=each lit column falls at its own speed, with a bright head and a tail that shrinks upward -->

```
let c = floor(u * 48);
let speed = .35 + hash(c, 1) * .9;
let d = fract(hash(c, 7) + t * speed * .5 - v * 1.3);
let lit = step(hash(c, 3), .6);
lit * exp(-d * 5) * step(d, .6)
```

`hash` gives each column its own fixed random numbers, so every column has its own speed and start. 48 is the number of rain lanes, one per dot column on this card. The `.6` in `lit` sets how many lanes have rain, and the 5 in `exp(-d * 5)` sets the length of the tails.

The head of a drop is the biggest dot, and its tail shrinks upward through the smaller sizes.

## Recipe 6: Hashed noise grid

<!-- VISUAL: kind=interactive · what=program · notice=a 16 × 16 grid of blocks flickering eight times a second -->

```
let cx = floor(u * 16);
let cy = floor(v * 16);
let n = hash(cx + floor(t * 8), cy);
step(.55, n) * (.4 + .6 * hash(cx, cy))
```

The card splits into 16 by 16 blocks, and each block picks a new random value eight times a second. 16 sets the block count across, 8 the flicker rate, and `.55` how many blocks are lit.

In dots, this looks like sensor noise or old television static. Each block covers 3 by 3 dots here, so the grain stays coarse and square.

## Recipe 7: Radial reveal mask

<!-- VISUAL: kind=interactive · what=program · notice=a disc of lit dots grows from the center every four seconds -->

```
let x = u - .5; let y = v - .5;
let r = length(x, y);
let progress = fract(t * .25);
let edge = progress * .7;
smoothstep(edge + .05, edge, r)
```

`progress` climbs from 0 to 1 and starts again. Each reveal lasts 1 / .25 = 4 seconds: use `.5` for 2 seconds or `.1` for 10. The `.05` sets the width of the soft band between dark and lit dots.

This makes an iris wipe. A disc of lit dots grows from the middle of the card until it nearly fills it, then starts again from nothing.

## Recipe 8: Orbiting sparks

<!-- VISUAL: kind=interactive · what=program · notice=six sparks circle the center, each with a soft halo of smaller dots -->

```
for i in 0..6 with glow = 0 {
  let a = t * .6 + i * TAU / 6;
  let x = u - .5 - .3 * cos(a); let y = v - .5 - .3 * sin(a);
  glow + .0015 / (x * x + y * y + .0015)
}
```

The loop adds up the light of six sparks. Each one sits at its own angle on a circle of radius .3, and all six turn together at .6 radians a second. A spark's light falls off with the square of the distance, so its center is a full dot and its halo steps down through the smaller sizes.

Change 6 in both places to get more sparks. Change `.0015` to make the halos bigger or smaller.

## Recipe 9: Drifting fog

<!-- VISUAL: kind=interactive · what=program · notice=soft banks of fog drift slowly left; change 3 to make the patches bigger or smaller -->

```
let f = fbm(u * 3 + t * .15, v * 3 - t * .05, 4, 7);
smoothstep(-.2, .5, f)
```

`fbm` adds 4 layers of smooth noise, each one finer and fainter than the last. The two `t` terms move the fog slowly left and a little down. 7 is the seed: any other number gives a different fog. The `smoothstep` turns the noise into a soft mask, so the gaps are dark and the thick parts are lit.

In dots, the fog reads as cloudy patches with soft edges. The quantize steps give each patch a few rings of dot sizes, like the contour lines on a weather map.
