import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DotStyle } from '../engine/types'
import { DotCanvas } from '../components/DotCanvas'
import { useThemeTokens } from '../site/theme/useTheme'
import { tileStyle } from '../widgets/types'
import { CI_FIGURES } from './ci-figures'
import { CiShell } from './ci-shell'
import { NARROW_BELOW, type CiFigureId } from './ci-shapes'

/** Bars are big sites and text is 5×7 on the cells, as on FigLattice's lattice side. */
const STYLE: DotStyle = { ...tileStyle, sizeMin: .4, sizeMax: 1.7 }

/**
 * One of the faster-ci post's figures (#554): still, drawn once, its numbers said in the label. Under `NARROW_BELOW`
 * px it draws the narrow layout (126 cells, short labels), so the 5×7 text stays readable on a phone. The box is
 * `CiShell`'s, sized by CSS before anything draws.
 */
export default function FigCi({ id }: { id: CiFigureId }) {
  const theme = useThemeTokens()
  const stage = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState<boolean>()
  // measured before the first paint, and again when the column changes width (a phone turned, a window resized)
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const pick = (w: number) => setNarrow(w < NARROW_BELOW)
    pick(el.clientWidth)
    const ro = new ResizeObserver(([e]) => pick(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const fig = useMemo(() => (narrow === undefined ? undefined : CI_FIGURES[id](narrow)), [id, narrow])
  const layers = useMemo(() => () => fig?.layers ?? [], [fig])
  return (
    <CiShell id={id} label={fig?.label} stageRef={stage}>
      {fig && <DotCanvas theme={theme} layers={layers} grid={fig.grid} style={STYLE} change={false} />}
    </CiShell>
  )
}
