/**
 * Card tags (#498, src/widgets/fresh.ts) for `pnpm verify`: one check per rule, so none can come back.
 *  - every tagged slug is a real card, and every release in the data reads as a version;
 *  - the floor is the release before the current one in src/changelog.ts, and the build defines it from there;
 *  - a tag shows for the current release, the one before it and anything newer, never older; NEW wins over UPDATED;
 *  - at the build floor no tag from an older release shows, and every card the current release added is NEW;
 *  - ALL lists NEW and UPDATED first in its TAG menu and takes `?tag=new` from the address.
 * Run alone: `pnpm exec tsx scripts/verify/fresh.ts`.
 */
import { readFileSync } from 'node:fs'
import { releases } from '../../src/changelog'
import { catalog } from '../../src/widgets/catalog'
import { addedIn, cardTag, compareVersions, taggedSlugs, tagSince, updatedIn } from '../../src/widgets/fresh'
import { ROWS, TAG_OPTIONS, readFilters } from '../../src/components/browse/data'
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
  assert('fresh: versions compare by number (0.9 before 0.19)', compareVersions('0.9', '0.19') < 0 && compareVersions('0.20', '0.19') > 0 && compareVersions('0.19', '0.19') === 0)

  // at 0.19 (0.20 current): 0.20's cards are NEW, 0.19's reworks UPDATED; a release later the reworks expire
  assert('fresh: a card added in 0.20 is NEW at floor 0.19', cardTag('lv-crest', '0.19') === 'new')
  assert('fresh: a card reworked in 0.19 is UPDATED at floor 0.19', cardTag('camera', '0.19') === 'updated')
  assert('fresh: a 0.19 rework has no tag once the floor is 0.20', cardTag('camera', '0.20') === undefined)
  assert('fresh: a card with no release line has no tag', cardTag('home-clock', '0') === undefined)
  assert('fresh: a card newer than the current release keeps its tag', cardTag('lv-crest', '0.18') === 'new')
  assert('fresh: tags are only NEW and UPDATED', tagged.every(s => [undefined, 'new', 'updated'].includes(cardTag(s, '0'))))
  // at the build's own floor, every tag comes from that release or newer: a publish expires the older tags on its own
  const stale = tagged.filter(s => { const t = cardTag(s, since); const v = t === 'new' ? addedIn(s) : t === 'updated' ? updatedIn(s) : undefined; return v && compareVersions(v, since) < 0 })
  assert('fresh: at the current floor no tag from an older release shows', !stale.length, stale.join(', '))
  const current = versions[0] ?? '0', fresh = tagged.filter(s => addedIn(s) === current)
  assert('fresh: every card the current release added is NEW', fresh.every(s => cardTag(s, since) === 'new'), `${current}: ${fresh.join(', ')}`)
  // any card whose add is inside the window is NEW, whatever its rework says
  const lost = ['0', '0.19', '0.20'].flatMap(f => tagged.filter(s => { const a = addedIn(s); return a && compareVersions(a, f) >= 0 && cardTag(s, f) !== 'new' }))
  assert('fresh: NEW wins over UPDATED', !lost.length, lost.join(', '))

  // ALL (Node has no build floor: every listed release counts)
  const crest = ROWS.find(r => r.slug === 'lv-crest')
  assert('fresh: ALL carries a NEW card under the tag new', !!crest?.tags.includes('new'))
  assert('fresh: ALL lists NEW then UPDATED first in its TAG menu', TAG_OPTIONS[0]?.[0] === 'new' && TAG_OPTIONS[1]?.[0] === 'updated', TAG_OPTIONS.slice(0, 3).map(([t]) => t).join(', '))
  assert('fresh: ALL reads ?tag=new from the address', readFilters('?tag=new').tag === 'new' && readFilters('?tag=updated').tag === 'updated')
}

if (/verify[\\/]fresh\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('fresh')
  freshChecks(assert)
  done('fresh checks passed')
}
