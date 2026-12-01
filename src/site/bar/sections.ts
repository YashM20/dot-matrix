/**
 * A post's sections for the site bar's menu (#40). The post body (the essay, a markdown post) is a lazy chunk under
 * the bar, so it hands its table of contents up through this small store instead of a prop.
 */
import { useEffect, useSyncExternalStore } from 'react'

export interface BarSection { id: string; title: string }

const NONE: readonly BarSection[] = []
let current: readonly BarSection[] = NONE
const subs = new Set<() => void>()
const set = (list: readonly BarSection[]) => { current = list; for (const f of subs) f() }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

/** The page's sections while it is mounted. Pass a stable list (a module constant or a memo). */
export function usePublishSections(list: readonly BarSection[]) {
  useEffect(() => { set(list); return () => set(NONE) }, [list])
}

/** The sections the page published, or none. */
export const useSections = () => useSyncExternalStore(subscribe, () => current, () => NONE)
