/**
 * Where pages mount likes (#169): behind the `likes` flag (on by default; hidden while the API answers 404), loaded lazily so neither the button
 * nor BotID is in any first load. `VITE_FLAG_LIKES=kill` leaves the chunks out of the build.
 *
 * On the card page the like row's place is held from the first paint (`.lk-slot`, src/components/widget/WidgetPage.css),
 * so the credits and the toolbar under it stay put when the button arrives (#758). The card page asks the API early
 * (`readLikes` in ./early.ts, while its board loads): a deployment without likes usually answers 404 before the rail
 * draws, and the rail then holds no place at all. A 404 that comes later drops the held place (a deployment without
 * likes, never the live site); an API that is down fills it with the paused button.
 */
import { lazy, Suspense, useEffect, useState } from 'react'
import { likesAnswer, readLikes } from './early'
import { useFlag } from '../../site/useFlag'
import type { Entry } from '../dwitter/gallery'

const Button = import.meta.env.VITE_FLAG_LIKES === 'kill' ? null : lazy(() => import('./LikeButton'))
const Gallery = import.meta.env.VITE_FLAG_LIKES === 'kill' ? null : lazy(() => import('./GalleryLikes'))

/** The like button for widget `uid`, by its stable id (renames keep their likes), in a row held from the first paint. */
export function WidgetLike({ uid, name }: { uid: string; name: string }) {
  const on = useFlag('likes')
  const [off, setOff] = useState(() => likesAnswer() === 'off')
  useEffect(() => {
    if (!on || off) return
    let live = true
    void readLikes().then(() => { if (live && likesAnswer() === 'off') setOff(true) })
    return () => { live = false }
  }, [on, off])
  return on && Button && !off ? <div className="lk-slot"><Suspense fallback={null}><Button item={`w:${uid}`} name={name} /></Suspense></div> : null
}

/** Like buttons for gallery programs. */
export function ProgramLikes({ entries }: { entries: readonly Entry[] }) {
  const on = useFlag('likes')
  return on && Gallery && entries.length ? <Suspense fallback={null}><Gallery entries={entries} /></Suspense> : null
}
