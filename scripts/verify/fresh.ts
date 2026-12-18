/**
 * Card tags (#498, src/widgets/fresh.ts) for `pnpm verify`: one check per rule, so none can come back.
 *  - every tagged slug is a real card, and every release in the data reads as a version;
 *  - the floor is the release before the current one in src/changelog.ts, and the build defines it from there;
 *  - a tag shows for the current release, the one before it and anything newer, never older; NEW wins over UPDATED;
 *  - at the build floor a card listed only under an older release has no tag; the current release lists its cards
 *    under ADDED or UPDATED (none for a release with no card change, never an empty list), and each card it added is NEW;
 *  - ALL lists NEW and UPDATED first in its TAG menu and takes `?tag=new` from the address; UPDATED is listed exactly
 *    while a card at the floor is UPDATED (#524);
 *  - TRENDING (#690): one tag per card in the order NEW, UPDATED, TRENDING; ALL filters `?tag=trending` by the live list
 *    and lists it after NEW and UPDATED only while the list holds a card; a kept list is dropped when broken, too old
 *    or from the future, and never holds more than 4 cards.
 * Run alone: `pnpm exec tsx scripts/verify/fresh.ts`.
 */
import { readFileSync } from 'node:fs'
import { releases } from '../../src/changelog'
import { catalog } from '../../src/widgets/catalog'
import { addedIn, cardTag, compareVersions, liveReleases, shownTag, taggedSlugs, tagSince, updatedIn } from '../../src/widgets/fresh'
import { ADDED, UPDATED } from '../../src/widgets/freshReleases'
import { MAX_AGE_MS, parseTrending } from '../../src/site/trending'
import { ROWS, TAG_OPTIONS, matches, readFilters, rowsAt, tagLabel, tagMenu, tagOptions } from '../../src/components/browse/data'
import { checker, type Assert } from '../lib/check'

const VERSION = /^\d+\.\d+$/

export function freshChecks(assert: Assert) {
  const slugs = new Set(catalog.map(([slug]) => slug)), tagged = taggedSlugs()
  const ghosts = tagged.filter(s => !slugs.has(s))
  assert('fresh: every tagged slug is a card in the catalog', !ghosts.length, ghosts.join(', '))
  const bad = tagged.flatMap(s => [addedIn(s), updatedIn(s)]).filter((v): v is string => !!v && !VERSION.test(v))
  assert('fresh: every release in the tag data reads as <major>.<minor>', !bad.length, bad.join(', '))

  // the rule's floor: the release before the current one, from the changelog's own list (newest first)
  const versions = releases.map(r => r.version), since = tagSince(versions)
  assert('fresh: the floor is the release before the current one', since === versions[1], `${since} vs ${versions.join(', ')}`)
  assert('fresh: the build defines the floor from the release list', /__TAG_SINCE__:\s*JSON\.stringify\(tagSince\(releases\.map\(/.test(readFileSync('vite.config.ts', 'utf8')))
  // the browser gets only the releases that can still tag a card (#785), and they give every card the tag the full lists do
  const wrong = [since, '0.19', '0.21'].flatMap(f => {
    const lists = [liveReleases(ADDED, f), liveReleases(UPDATED, f)].map(l => new Set(Object.values(l).flat()))
    return tagged.filter(s => cardTag(s, f) !== (lists[0].has(s) ? 'new' : lists[1].has(s) ? 'updated' : undefined)).map(s => `${s}@${f}`)
  })
  assert('fresh: the build ships the releases that still tag, and drops no tag with the rest', !wrong.length && /liveReleases\(ADDED, since\)[\s\S]*liveReleases\(UPDATED, since\)/.test(readFileSync('vite.config.ts', 'utf8'))
    && Object.keys(liveReleases(UPDATED, since)).every(v => compareVersions(v, since) >= 0), wrong.slice(0, 5).join(', '))
  assert('fresh: versions compare by number (0.9 before 0.19)', compareVersions('0.9', '0.19') < 0 && compareVersions('0.20', '0.19') > 0 && compareVersions('0.19', '0.19') === 0)

  // at 0.19 (0.20 current): 0.20's cards are NEW, 0.19's reworks UPDATED; a release later the reworks expire
  assert('fresh: a card added in 0.20 is NEW at floor 0.19', cardTag('lv-crest', '0.19') === 'new')
  assert('fresh: a card reworked in 0.19 is UPDATED at floor 0.19', cardTag('camera', '0.19') === 'updated')
  assert('fresh: a 0.19 rework has no tag once the floor is 0.20', cardTag('camera', '0.20') === undefined)
  assert('fresh: a card with no release line has no tag', cardTag('home-clock', '0') === undefined)
  assert('fresh: a card newer than the current release keeps its tag', cardTag('lv-crest', '0.18') === 'new')
  assert('fresh: tags are only NEW and UPDATED', tagged.every(s => [undefined, 'new', 'updated'].includes(cardTag(s, '0'))))
  // at the build's own floor, cards listed only under older releases have expired (lines are never deleted, so the
  // 0.19 reworks stay in the data as the expired case)
  const newest = (s: string) => [addedIn(s), updatedIn(s)].filter((v): v is string => !!v).sort(compareVersions).at(-1) ?? '0'
  const expired = tagged.filter(s => compareVersions(newest(s), since) < 0)
  const shown = expired.filter(s => cardTag(s, since) !== undefined)
  assert('fresh: at the current floor a card listed only under an older release has no tag', expired.length > 0 && !shown.length, `floor ${since}, ${expired.length} expired, shown: ${shown.join(', ')}`)
  // a release lane that adds a version to src/changelog.ts lists its cards under that version: the new ones in ADDED,
  // the reworked ones in UPDATED. A release can add no card (0.25 only reworked FLOW) or touch none on screen (0.26 was
  // speed work only, with no golden moved), but a version it opens in either list holds at least one card
  const current = versions[0] ?? '0', fresh = tagged.filter(s => addedIn(s) === current)
  const empty = ([['ADDED', ADDED], ['UPDATED', UPDATED]] as const).filter(([, l]) => current in l && !l[current]?.length).map(([n]) => n)
  assert('fresh: the current release opens no empty card list under ADDED or UPDATED', !empty.length && (!(current in ADDED) || fresh.length > 0), `${current}: empty in ${empty.join(', ')}; ${fresh.length} under ADDED, ${UPDATED[current]?.length ?? 0} under UPDATED`)
  assert('fresh: every card the current release added is NEW', fresh.every(s => cardTag(s, since) === 'new'), `${current}: ${fresh.join(', ')}`)
  // any card whose add is inside the window is NEW, whatever its rework says
  const lost = ['0', '0.19', '0.20'].flatMap(f => tagged.filter(s => { const a = addedIn(s); return a && compareVersions(a, f) >= 0 && cardTag(s, f) !== 'new' }))
  assert('fresh: NEW wins over UPDATED', !lost.length, lost.join(', '))

  // ALL (Node has no build floor: every listed release counts)
  const crest = ROWS.find(r => r.slug === 'lv-crest')
  assert('fresh: ALL carries a NEW card under the tag new', !!crest?.tags.includes('new'))
  assert('fresh: ALL lists NEW then UPDATED first in its TAG menu', TAG_OPTIONS[0]?.[0] === 'new' && TAG_OPTIONS[1]?.[0] === 'updated', TAG_OPTIONS.slice(0, 3).map(([t]) => t).join(', '))
  assert('fresh: ALL reads ?tag=new from the address', readFilters('?tag=new').tag === 'new' && readFilters('?tag=updated').tag === 'updated')

  // UPDATED in ALL's TAG menu (#524): listed exactly while a card at the floor is UPDATED, so it leaves with the last
  // rework in the window and comes back with the next one
  const lists = (f: string) => tagMenu(rowsAt(f)).some(([t]) => t === 'updated')
  const off = ['0', '0.19', '0.20', '0.21', '0.22', since, '99'].filter(f => lists(f) !== rowsAt(f).some(r => r.tags.includes('updated')))
  assert('fresh: ALL lists UPDATED exactly while a card at the floor is UPDATED', !off.length, off.length ? `wrong at floor ${off.join(', ')}` : undefined)
  assert('fresh: ALL lists UPDATED with a rework in the window (floor 0.19) and drops it with none (a floor past every release)', lists('0.19') && !lists('99'))
  // 0.22's reworks were added in 0.20 and 0.21, so at today's build floor they show NEW (NEW wins); once 0.22 is the
  // current release (floor 0.21), CREST shows UPDATED and the menu lists it again
  assert('fresh: a 0.22 rework of a card added before the next floor brings UPDATED back (CREST at floor 0.21)', cardTag('lv-crest', '0.21') === 'updated' && lists('0.21'))

  // TRENDING (#690): one tag per card, NEW then UPDATED then TRENDING
  const trend = ['lv-crest', 'camera', 'home-clock']
  assert('trending: a card shows one tag, NEW before UPDATED before TRENDING', shownTag('lv-crest', trend, '0.19') === 'new' && shownTag('camera', trend, '0.19') === 'updated'
    && shownTag('home-clock', trend, '0.19') === 'trending' && shownTag('camera', trend, '0.20') === 'trending' && shownTag('home-clock', [], '0.19') === undefined)
  const opts = tagOptions(['home-clock', 'music']), fresh0 = TAG_OPTIONS.filter(([t]) => t === 'new' || t === 'updated').length
  assert('trending: ALL lists TRENDING right after NEW and UPDATED, with its count, only while the list holds a card', opts[fresh0]?.[0] === 'trending' && opts[fresh0]?.[1] === 2 && opts.length === TAG_OPTIONS.length + 1
    && tagOptions([]) === TAG_OPTIONS && tagLabel('trending') === 'TRENDING', opts.slice(0, 4).map(([t]) => t).join(', '))
  const home = ROWS.find(r => r.slug === 'home-clock')!, other = ROWS.find(r => r.slug === 'music')!, f = readFilters('?tag=trending')
  assert('trending: ALL reads ?tag=trending and filters by the live list (a NEW card on the list counts too)', f.tag === 'trending' && matches(home, f, ['home-clock']) && !matches(other, f, ['home-clock']) && !matches(home, f, [])
    && matches(crest!, f, ['lv-crest']))
  const now = Date.UTC(2026, 11, 14), kept = (at: number, t: unknown) => parseTrending(JSON.stringify({ at, t }), now)
  assert('trending: a kept list shows while fresh, at most 4 cards, junk slugs dropped', JSON.stringify(kept(now - 3600_000, ['a', 'b', 'c', 'd', 'e'])) === '["a","b","c","d"]' && JSON.stringify(kept(now, ['ok', 'Bad Slug', 3, '../x'])) === '["ok"]')
  assert('trending: a kept list too old, from the future or broken shows nothing', !kept(now - MAX_AGE_MS - 1, ['a']).length && !kept(now + 3600_000, ['a']).length
    && !parseTrending('{', now).length && !parseTrending(null, now).length && !parseTrending('{"at":"x","t":["a"]}', now).length)
}

if (/verify[\\/]fresh\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('fresh')
  freshChecks(assert)
  done('fresh checks passed')
}
