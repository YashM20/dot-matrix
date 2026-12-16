/**
 * Short links and hidden posts, routed through `vercel.json` with no build (#597). `./vercel-routes.ts` plays the rules
 * against the set of pages the build writes (postbuild: `<uid>/index.html` per card, the boards, the blog), so:
 *  - every card's short link, `/<uid>` and `/<uid>/`, serves its own built page; typed with capitals it reaches the app
 *    (index.html), which lowercases it;
 *  - every retired card's uid (`removedCards`) redirects in one hop to its board;
 *  - every id in `src/widgets/ids.json` is one of the two, so none is dropped;
 *  - uid-shaped ids no card has (a fixed few, one-letter misses of real ids and 500 random ones, the same every run)
 *    get the 404 page in both slash forms, never the home page with a 200 (a soft 404);
 *  - a post behind a release flag that is off still opens blog.html (a browser with the flag on shows it), a post that
 *    ships opens its own page, and the sitemap and the blog index leave the hidden ones out.
 * `./seo-check.ts` plays the same rules against a real `dist/` after the build.
 *
 *   npx tsx scripts/site/short-links.ts   → exit 1 on a failure (in `pnpm check:static`)
 */
import { readFileSync } from 'node:fs'
import { checker } from '../lib/check'
import { catalog } from '../../src/widgets/catalog'
import { boardIds } from '../../src/widgets/manifest'
import { removedCards } from '../../src/widgets/removed'
import { UID_ALPHABET } from '../../src/site/routes'
import { FLAGGED_POSTS, POSTS, postPath } from '../../src/blog/posts'
import { sitemapEntries } from './seo'
import { blogIndexBody } from './seo-html'
import { readVercel, route, show } from './vercel-routes'

const { assert, done } = checker('short-links')
const vercel = readVercel()
const ids = Object.values(JSON.parse(readFileSync('src/widgets/ids.json', 'utf8')) as Record<string, string>)
const known = new Set(ids)
const removed = new Map(Object.values(removedCards).map(([uid, board]) => [uid, board]))

// the pages the build writes, as paths relative to dist/ (scripts/site/postbuild.ts, scripts/site/seo.ts)
const files = new Set<string>([
  'index.html', '404.html', 'blog.html', 'blog/index.html', ...boardIds.map(id => `${id}/index.html`),
  ...catalog.flatMap(([slug, uid]) => [`${uid}/index.html`, `widget/${slug}/index.html`, `widget/${uid}/index.html`]),
  ...POSTS.map(p => `blog/${p.slug}/index.html`),
])
const at = (path: string, exact = true) => show(route(vercel, files, path, exact))

const live = new Set(catalog.map(([, uid]) => uid))
const dropped = ids.filter(u => !live.has(u) && !removed.has(u)), ghost = [...live, ...removed.keys()].filter(u => !known.has(u))
assert(`short-links: all ${ids.length} ids in ids.json are a card (${live.size}) or a retired card (${removed.size}), and no card's uid is missing from it`, !dropped.length && !ghost.length, [dropped.length ? `dropped ${dropped.join(', ')}` : '', ghost.length ? `not in ids.json ${ghost.join(', ')}` : ''].filter(Boolean).join('; '))

// every reading of the rules: Vercel's (exact) and the loose one (any literal case, optional slash) seo-check also uses
for (const exact of [true, false]) {
  const how = exact ? 'exactly' : 'loosely'
  const liveBad = [...live].flatMap(u => [[`/${u}`, `${u}/index.html`], [`/${u}/`, `${u}/index.html`], [`/${u.toUpperCase()}`, 'index.html'], [`/${u.toUpperCase()}/`, 'index.html']]
    .flatMap(([p, want]) => (at(p, exact) === want ? [] : [`${p}: ${at(p, exact)}, want ${want}`])))
  assert(`short-links: every card's short link serves its own page (capitals: the app), reading vercel.json ${how}`, !liveBad.length, liveBad.slice(0, 6).join('; '))
  const goneBad = [...removed].flatMap(([u, board]) => [`/${u}`, `/${u}/`].flatMap(p => {
    const got = at(p, exact), to = got.slice(2)
    return got === `→ /${board}/` && at(to) === `${board}/index.html` ? [] : [`${p}: ${got}`]
  }))
  assert(`short-links: every retired card's short link redirects to its board in one hop, reading vercel.json ${how}`, !goneBad.length, goneBad.slice(0, 6).join('; '))
}

// ids no card has: fixed ones, a one-character miss of each real id, and random ones from a fixed seed
let seed = 597
const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 16
const randomId = () => Array.from({ length: 8 }, () => UID_ALPHABET[rand() & 31]).join('')
const misses = ids.map(u => u.slice(0, 7) + UID_ALPHABET[(UID_ALPHABET.indexOf(u[7]) + 1) % 32])
const uidShaped = (s: string) => /^(?=(?:[^0-9]*[0-9]){2})[0-9a-hjkmnp-tv-z]{8}$/.test(s)
const unknown = [...new Set(['ab12cd34', '12345678', '00000000', 'zz99zz99', ...misses, ...Array.from({ length: 2000 }, randomId).filter(uidShaped).slice(0, 500)])].filter(u => !known.has(u))
const through = unknown.flatMap(u => [`/${u}`, `/${u}/`].flatMap(p => [true, false].flatMap(exact => (at(p, exact) === '404' ? [] : [`${p}: ${at(p, exact)}`]))))
assert(`short-links: ${unknown.length} uid-shaped ids no card has get the 404 page, with and without the slash`, unknown.length > 300 && !through.length, through.slice(0, 6).join('; '))

// posts behind a release flag: their URL opens blog.html while the build leaves them out, their own page once it ships
const hidden = FLAGGED_POSTS.filter(s => !POSTS.some(p => p.slug === s))
const postBad = [...hidden.flatMap(s => [[postPath(s), 'blog.html'], [`/blog/${s}`, 'blog.html']]), ...POSTS.flatMap(p => [[postPath(p.slug), `blog/${p.slug}/index.html`]])]
  .flatMap(([p, want]) => (at(p) === want ? [] : [`${p}: ${at(p)}, want ${want}`]))
assert(`short-links: the ${hidden.length} hidden posts open blog.html and every shown post its own page`, !postBad.length, postBad.join('; '))
const listed = sitemapEntries([]).map(e => e.path), index = blogIndexBody()
const leaks = hidden.filter(s => listed.includes(postPath(s)) || index.includes(`href="${postPath(s)}"`))
assert('short-links: the sitemap and the blog index leave out every post whose flag is off', !leaks.length, leaks.join(', '))

done('short links and hidden posts route as they should')
