/**
 * The blog's entry: the styles and a few hundred bytes of script. A built post has its top in the HTML (#779): this
 * lets it reach the screen, and only then fetches the page (`./app.tsx`, with React) and the post's text in one burst
 * (#803). Scripts named in the HTML raced the top for the connection, and Lighthouse adds every request that finished
 * before an image's paint to that image's time: about 130 kB of script, a second on a phone. The index has no built top,
 * so it starts at once, and its HTML names the page's chunks (scripts/site/postbuild.ts).
 * Keep static imports here small and free of React: scripts/site/perf-check.ts holds the limit.
 */
import '../essay/essay.css'
import './blog.css'
import { builtHero, builtTopPainted, preloadBody } from './painted'

const hero = builtHero() // read before React takes the built top's place
void builtTopPainted().then(() => { preloadBody(); return import('./app') }).then(app => app.start(hero))
