import { useId, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { Panel } from '../ui/kit'
import { flag } from '../../site/flags'
import { NextIcon } from '../../components/icons'

/** The Field IR figure's first program, when the page gives none. */
export const IR_START = `// sun: follows your pointer, rays turning
let on = step(.001, pointer.x + pointer.y);
let x = u - mix(.5, pointer.x, on);
let y = v - mix(.5, pointer.y, on);
let d = length(x, y);
let rays = .5 + .5 * sin(atan(y, x) * 9 + t * 1.5 - d * 12);
smoothstep(.2, .17, d) + rays * smoothstep(.48, .2, d) * .6`

/**
 * The Field IR figure's markup: the program's text box and the panel its card draws in (`children`). `FigIR` fills it,
 * and `IrWait` shows it before `FigIR` is in, so the box and the program's text are the same before and after.
 */
export function IrFrame({ id, src, area, status, error, href, children }: {
  id: string; src: string; area: TextareaHTMLAttributes<HTMLTextAreaElement>; status?: string; error?: boolean; href?: string; children: ReactNode
}) {
  return (
    <div className="ir">
      <div className="ir-code">
        <label className="ctl-label" htmlFor={`${id}-src`}>Field IR source ({new TextEncoder().encode(src).length} B)</label>
        <textarea id={`${id}-src`} value={src} spellCheck={false} rows={9} aria-describedby={`${id}-status`} {...area} />
        <span id={`${id}-status`} className={error ? 'ir-status ir-status--err' : 'ir-status'} role="status">{status}</span>
        {flag('make') && <a className="ctl-link" href={href}>Open in MAKE · CODE<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>}
      </div>
      <Panel label="THE PROGRAM, SAMPLED">
        <div className="stage stage--sq">{children}</div>
      </Panel>
    </div>
  )
}

/**
 * The figure before its chunk is in (#803): the program to read, an empty square for its card. The cookbook opens on one,
 * and on a phone its text is the largest thing on the first screen, so the built page carries it in the HTML
 * (scripts/site/post-top-html.ts) and it no longer paints behind the engine's chunks. Inert: nothing here can be edited yet.
 */
export const IrWait = ({ src = IR_START }: { src?: string }) => (
  <div inert><IrFrame id={useId()} src={src} area={{ readOnly: true }} href="/?make=code"><div style={{ aspectRatio: '1 / 1' }} /></IrFrame></div>
)
