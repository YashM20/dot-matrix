# Matrix cards for shadcn

<!-- VISUAL: kind=card · what=ui-knob · notice=drag the knob or focus it and press the arrow keys; the registry installs this same card -->

The Knob above comes from the [COMPONENTS board](/components/). You can put the same card in your own React app with one command. MATRIX publishes its cards as a shadcn registry named `@matrix`, and the shadcn CLI copies the code into your project, so you own it and can change it.

The registry has 23 items: the engine and card host, four board files, 16 cards, a dot text component and the MATRIX logo. Each card installs the engine it runs on, so one command is enough for any of them.

## What you need

Any React project that already uses shadcn works. That means a `components.json` at the root and an `@/` import alias in your TypeScript and bundler config. If you don't have one yet, the [shadcn installation guide](https://ui.shadcn.com/docs/installation) walks through both for Next.js, Vite and the rest.

The items add no npm packages. They need React and nothing else, and they don't touch your CSS, your Tailwind config or your theme.

## Add the registry

Open `components.json` and add the `@matrix` namespace under `registries`:

```json
{
  "registries": {
    "@matrix": "https://matrix.reactopia.me/r/{name}.json"
  }
}
```

The CLI fills `{name}` with the item you ask for. `matrix-timer` becomes `https://matrix.reactopia.me/r/matrix-timer.json`. The list of every item is at [matrix.reactopia.me/r/registry.json](https://matrix.reactopia.me/r/registry.json).

## Install a card

<!-- VISUAL: kind=card · what=home-clock · notice=the Home card from the MICRO UI board, the one the first command below installs -->

Ask for a card by its item name:

```sh
npx shadcn@latest add @matrix/matrix-home-clock
```

You can ask for several at once:

```sh
npx shadcn@latest add @matrix/matrix-ui-knob @matrix/matrix-dot-text @matrix/matrix-logo
```

A full URL works too, with no namespace in `components.json`:

```sh
npx shadcn@latest add https://matrix.reactopia.me/r/matrix-timer.json
```

Each card also pulls in `matrix-core` and the board file it needs. Every file lands in two folders under your aliases: `lib/matrix/` for the engine and boards, and `components/matrix/` for the React parts. In a Vite app with `@/` pointing at `src/`, the Home card puts its component at `src/components/matrix/matrix-home-clock.tsx`, the card host at `src/components/matrix/dot-card.tsx` and the runtime at `src/lib/matrix/widgets/mount.ts`.

Nothing installs over `lib/utils.ts` or `components/ui/`. Every item name starts with `matrix-`, so it can sit next to any other registry in the same `components.json`.

## The 16 cards

| Item | Board | Controls |
|---|---|---|
| `matrix-timer`, `matrix-home-clock`, `matrix-weather`, `matrix-music` | [MICRO UI](/henry/) | none |
| `matrix-ui-segmented`, `matrix-ui-stepped-slider`, `matrix-ui-knob`, `matrix-ui-stepper` | [COMPONENTS](/components/) | one value each |
| `matrix-ui-check`, `matrix-ui-tabs`, `matrix-ui-progress`, `matrix-ui-loaders` | [COMPONENTS](/components/) | one or two values each |
| `matrix-ui-keypad`, `matrix-ui-text-field` | [COMPONENTS](/components/) | twelve keys, a callsign length |
| `matrix-audio-levels` | [AUDIO](/audio/) | none |
| `matrix-hb-agent` | [HEARTBEAT](/heartbeat/) | an agent state |

The component name is the item name in PascalCase, with `ui-` dropped. `matrix-ui-knob` exports `MatrixKnob`, and `matrix-home-clock` exports `MatrixHomeClock`.

## Put it on a page

```tsx
import { MatrixHomeClock } from '@/components/matrix/matrix-home-clock'
import { MatrixKnob } from '@/components/matrix/matrix-ui-knob'

export function Panel() {
  return (
    <div style={{ display: 'flex', gap: 16 }}>
      <MatrixHomeClock style={{ width: 320 }} />
      <MatrixKnob style={{ width: 320 }} data={{ gain: 0.7 }} onInput={(patch, data) => console.log(patch, data)} />
    </div>
  )
}
```

A card fills the width you give it and keeps its shape. It sits in the site's card frame: the theme's surface colour, a 1 px hairline and a 12 px corner radius, with 16 px of padding inside. Set `--matrix-card-pad` on a parent to change the padding.

The cards and the dot text start with `'use client'`, so they work in the Next.js App Router as well as in Vite. A card draws in the browser after it mounts.

## Data and input

Every card takes the same props:

- `data`: numbers merged over the card's defaults. The Knob's one value is `gain`, from 0 to 1, and it starts at 0.64.
- `onInput(patch, data)`: called when someone drags, clicks or types on a card with controls. `patch` holds the keys that changed, and `data` is the card's whole state after the change.
- `theme`: the dot colours. The default is the dark MATRIX theme with its one red accent.
- `renderer`: `auto`, `svg` or `canvas`. `auto` draws SVG for a still card under 2,000 dots and Canvas for anything animated or denser.
- `pitch`: the dot spacing in px.
- `animated` and `reducedMotion`: run or stop the card's clock. With reduced motion on, a card shows one still frame.
- `enter`, `className` and `style`.

The card keeps its own state, so a control works with no props at all. Pass `data` when your app owns the value. Tab moves between a card's controls, and the arrow keys change the focused one.

To change the accent, spread the default theme and replace one colour:

```tsx
import { dot480 } from '@/lib/matrix/widgets/mount'

<MatrixKnob theme={{ ...dot480, dotActive: '#2F6BFF' }} />
```

## Dot text and the logo

`matrix-dot-text` draws any string in the site's 5×7 dot font, so each glyph pixel lands on one dot:

```tsx
<MatrixDotText text="12:45" weight="bold" tone="active" pitch={6} />
```

`weight="bold"` draws each glyph with two-dot strokes, 10×14 dots in all. `tone` picks the light text colour (`value`, the default), the accent (`active`) or one of two greys (`idle`, `mid`). `pitch` sets the dot spacing in px and starts at 4.

`matrix-logo` is the MATRIX mark as an inline SVG of 25 dots. It follows the light or dark colour scheme on its own. `size` sets its width and height in px, and the dots land on whole pixels at 16, 32 and 48. Recolour it with `--matrix-logo-on`, `--matrix-logo-off` and `--matrix-logo-accent`.

## Where the code comes from

The registry ships the code this site runs. A script reads the engine and board files in the site's source and lists them as they are, so a fix on the site reaches the registry on the next deploy. The cards you install draw the same dots as the cards on the boards.

To pick up a later fix, run the same `add` command again with `--overwrite`. It replaces your copy, so save any edits you made to it first.
