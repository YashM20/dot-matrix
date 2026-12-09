/**
 * The faster-ci figures' box (#554): the panel, its title and a stage sized to the figure's grid (./ci-shapes.ts).
 * `figures.tsx` shows it empty while `FigCi.tsx` loads and `FigCi.tsx` draws into it, so the box is the same before
 * and after and the page does not move. The stage's ratio flips with a container query, at the width where
 * `FigCi.tsx` switches to the narrow layout (blog.css, `.ci-panel`).
 */
import type { CSSProperties, ReactNode, Ref } from 'react'
import { CI_SHAPES, type CiFigureId } from './ci-shapes'

/** The panel with the figure's title and its stage; `children` is the drawing, none while it loads. */
export function CiShell({ id, label, stageRef, children }: { id: CiFigureId; label?: string; stageRef?: Ref<HTMLDivElement>; children?: ReactNode }) {
  const { title, wide, narrow } = CI_SHAPES[id]
  const ratio = { '--ci-wide': `${wide[0]} / ${wide[1]}`, '--ci-narrow': `${narrow[0]} / ${narrow[1]}` } as CSSProperties
  return (
    <div className="panel ci-panel">
      <div className="panel-label">{title}</div>
      <div ref={stageRef} className="stage stage--wide ci-stage" style={ratio} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>{children}</div>
    </div>
  )
}
