# How the live cards get their data

<!-- VISUAL: kind=card · what=live-aurora · notice=the curtain follows NOAA's K-index; drag across the scene or the strip to pick a 3-hour slot from the last three days -->

The [LIVE board](/live/) has four cards that read real data: the weather, now playing, a year of GitHub contributions and the aurora. The aurora above draws the planetary K-index (Kp) from NOAA's Space Weather Prediction Center. Drag across it, or focus it and press the arrow keys, to step through the last three days. End jumps back to now.

This guide follows one number from the API to the dots. It covers where each card's data comes from, how often the page asks for it, what the card shows when the network is gone, and how a number becomes dots. The [WORLD board](/world/) runs on the same code, so it gets a section too.

## No keys and no server

Each card talks to a public API that needs no key and allows calls from a browser:

| Card | Source | Asks every |
|---|---|---:|
| Weather | Open-Meteo forecast | 10 min |
| Contributions | github-contributions-api, then GitHub's events API | 30 min |
| Aurora | NOAA SWPC planetary K-index | 30 min |
| ISS (WORLD) | wheretheiss.at | 10 s |
| Earthquakes (WORLD) | USGS feed of the past day, M2.5 and up | 5 min |

There is no server of ours in the middle. Your browser calls each API itself, and the site's content security policy lets the page reach those six hosts and its own, and no others. No request carries a token or a cookie.

The weather is for Tokyo until you name a place in the link: [/live/?lat=51.51&lon=-0.13&place=London](/live/?lat=51.51&lon=-0.13&place=London). `gh=` picks the GitHub user in the same way. The page checks every parameter. A latitude past 90, a name that isn't a valid GitHub user or a place with no letters the dot font can draw falls back to the default.

Now playing has no API to call. Browsers never tell a page what other apps are playing, so the card reads this page's own Media Session and anything pushed to it. Until something plays, it shows a sample track.

## One source per feed

Every feed is a source, made with one function, `createSource` in `src/data/source.ts`. A source takes payloads from its transports, checks them, maps them to numbers and hands those numbers to the cards:

```
transport (poll, push, socket) → payload → parse → map → { key: number } → cards
```

The weather source shows the whole shape in a few lines:

```ts
createSource({
  id: 'weather', statusKey: 'wxStatus', textKeys: ['wxPlace'], staleMs: 3 * 10 * 60_000,
  fixture: mapWeather(WEATHER_FIXTURE, 'TOKYO'),
  map: p => mapWeather(parseOpenMeteo(p), place),
  transports: [poll(fetchWeather, 10 * 60_000), broadcast('weather')],
})
```

`poll` asks the API on a timer. `broadcast` listens on a BroadcastChannel named `dot480:weather`, so another tab on the same site can push a payload in. That's how the now-playing card takes a track:

```js
new BroadcastChannel('dot480:now-playing')
  .postMessage({ title: 'Night Bus', artist: 'You', position: 40, duration: 200, playing: true })
```

Run it in the browser console of any tab on the site, with the LIVE board open. The title, the cover and the playhead change, and the footer turns to LIVE.

Cards only ever see numbers. A string such as a city or a track title travels as a number too: its FNV-1a hash, with the string kept in a table beside it. The same string gives the same number on every machine, so a changed title is just a changed number.

## Fresh and cheap

Each interval follows how fast its data changes. Weather changes over hours, so 10 minutes is plenty. The K-index comes in 3-hour slots, so every 30 minutes catches a new slot soon enough. The ISS moves about 76 km in 10 seconds, so it gets the shortest interval.

The page asks less than those numbers suggest:

- While the tab is hidden, no source asks for anything. When you come back, a poll that came due in the meantime runs at once.
- The aurora, the ISS and the earthquakes also stop while their card is more than 64 px outside the window. An IntersectionObserver watches the card, so on the LIVE board, scrolling past the aurora stops its requests.
- A request that fails waits before it tries again: 2 to the power of the attempt, times a base, up to a cap, with a random factor between 0.5 and 1. For the aurora that means up to 30 s, then up to 1 minute, then 2, and never more than an hour. When an API says how long to wait (a `Retry-After` header, or GitHub's rate-limit reset), the source waits at least that long.
- The contributions card asks the github-contributions-api first, which returns a full year in one request. If that fails, it falls back to GitHub's public events API, which gives 90 days and allows 60 requests an hour without a token.

## Failing quietly

<!-- VISUAL: kind=card · what=live-weather · notice=the footer says where the numbers came from: LIVE, CACHED, or SAMPLE when there is no network -->

Every response is treated as hostile until it passes a shape check. The check tests types, ranges and list lengths, so a Kp must be a number from 0 to 9 and the ISS must fly between 150 and 1,000 km up. The K-index feed may send at most 400 rows, and a reply that says it's over 64 kB is refused before its body is read. A K-index request with no reply in 15 s is cancelled. A response that fails any of this counts as a failed request.

A failed request never blanks a card. The card keeps the last good value on screen and only its footer changes. The footer has three states:

| Footer | What it means |
|---|---|
| LIVE | the last request worked, and its value is fresh |
| CACHED | the last good value, kept after a failed request, or a value older than three polls (six for the ISS) |
| SAMPLE | nothing has arrived yet and nothing is cached, so the card shows its sample data |

Each good value is saved in localStorage, so a reload starts from CACHED rather than from the sample. Only the mapped numbers and their strings are saved, nothing else from the response. A cached value older than 7 days is thrown away (1 hour for the ISS, 1 day for the earthquakes).

The aurora adds a fourth word. NOAA sometimes answers on time with old data. When the latest slot ended more than 6 hours ago, the footer reads DELAYED instead of LIVE, and the readout stops saying NOW.

The sample data is fixed. The aurora's sample is three days ending at 09:00 UTC on 1 January 2026: a quiet start at Kp 0.67, an unsettled night, then a storm at Kp 7 three hours before the end and 5 at the end. Snapshots, tests and the site's pinned card images only ever draw this sample, so they never touch the network. The browser tests keep the aurora on its sample too.

## Numbers into dots

<!-- VISUAL: kind=card · what=live-contribs · notice=one dot per day for a year, sized and toned by how busy the day was; today's dot is red -->

Each card turns its numbers into dots its own way, on the same 144 by 144 tile grid.

**Weather.** The temperature is drawn in big dot digits. Under it, the next 12 hours are 12 dot columns. Each column's height is scaled between the 12-hour low and high, with a span of at least 2 degrees, so a flat day stays flat and the bars use 12% to 100% of their 18 cells.

**Contributions.** Each day is one dot, seven to a column, 53 columns for the year. GitHub sorts days into five levels. When the API leaves the level out, the card works it out from the quartiles of the days with any activity. Each level has a dot size and a tone. Sizes stop at 0.8 of the dot spacing, so a busy week still reads as separate dots, and that leaves levels 2 and 3 the same size in two tones. Today's dot is red.

**Aurora.** The strip along the bottom has one column per 3-hour slot, 24 slots for three days. A slot gets one dot for Kp 0 and up to six for Kp 9. Slots from Kp 5- up are a step brighter, since that's where NOAA's storm scale starts at G1. Kp also drives the scene: how high the curtain hangs, how far it folds, and how tall and bright the rays are. From Kp 6- the ray tops get a thin red fringe. The readout writes Kp in thirds, as NOAA does: 4.67 is 5-, 5 is 5 and 5.33 is 5+.

When a new value arrives, numbers such as the temperature or the contribution total glide to it on a spring that closes half the gap every 0.12 s. Text that changes, like a new track title, dissolves into the new words.

## The WORLD board

<!-- VISUAL: kind=card · what=world-quakes · notice=the past day's earthquakes of M2.5 and up on a dot map, sized by magnitude, the newest in red -->

The WORLD board uses the same sources, footer and fallbacks. Its feeds add one more state: until the first answer arrives and with nothing cached, the footer says LOADING.

The earthquake card asks the USGS every 5 minutes for the past day's quakes of magnitude 2.5 and up. A busy day is about 20 kB. The card keeps the newest 32 and counts the rest. Each quake is a dot on the map. Its size is 1.3 at M2.5 and grows by 0.8 for each step of magnitude, up to 4.8. The newest quake is red. Tap the map, or use the arrow keys, to read one out.

The ISS card asks wheretheiss.at for two positions in one request, now and a minute ago. The pair gives the direction the station is moving, which sets its ground track. The day and night card needs no network at all. It works out where the Sun is from your device's clock, and its footer says ON DEVICE.
