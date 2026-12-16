/**
 * The blog's entry: the styles and a few hundred bytes of script. A built post has its top in the HTML (#779): this
 * lets it reach the screen, and only then fetches the page (`./app.tsx`, with React) and the post's text in one burst
 * (#803). Scripts named in the HTML raced the top for the connection, and Lighthouse adds every request that finished
 * before an image's paint to that image's time: about 130 kB of script, 1.1 s on a phone. The index has no built top, so
 * it starts at once, and its HTML names the page's chunks (scripts/site/postbuild.ts).
 * Keep static imports here small and free of React: scripts/site/perf-check.ts holds the limit.
 */
import '../essay/essay.css'
import './blog.css'
import { loadBody } from './load'
import { builtHero, builtTopPainted } from './painted'

// read before React takes the built top's place
const hero = builtHero(), path = location.pathname
// a body that fails to load here is asked for again by the page, which can reload for a new deploy or show its error state
void builtTopPainted().then(() => Promise.all([import('./app'), loadBody(path).catch(() => undefined)]))
  .then(([app, body]) => app.start({ hero, body, load: () => loadBody(path) }))
