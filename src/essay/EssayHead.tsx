import type { ReactNode } from 'react'
import { DotTitle } from './ui/DotTitle'
import { ESSAY_LEDE, ESSAY_TITLE } from './lede'

/**
 * The top of the essay: the post's line and hero (`top`), the dot title and the lede, then `children` (the contents
 * list). `./Essay.tsx` draws it, and so does the blog's first chunk while the essay's chunk loads (`art={false}`: the
 * title's box with no dots yet), so on a phone the lede, the page's largest text, paints with the first frame in the
 * same box the essay puts it in (#644).
 */
export function EssayHead({ top, art = true, children }: { top: ReactNode; art?: boolean; children?: ReactNode }) {
  return (
    <header className="hero">
      {top}
      <DotTitle text={ESSAY_TITLE} level={1} max={10} smooth art={art} />
      <p className="lede">{ESSAY_LEDE.text}</p>
      {children}
    </header>
  )
}
