import { useMemo } from 'react'
import type { DotStyle } from '../engine/types'
import { DotCanvas } from '../components/DotCanvas'
import { useThemeTokens } from '../site/theme/useTheme'
import { tileStyle } from '../widgets/types'
import { Panel } from '../essay/ui/kit'
import { CI_FIGURES, type CiFigureId } from './ci-figures'

/** Bars are big sites and text is 5×7 on the cells, as on FigLattice's lattice side. */
const STYLE: DotStyle = { ...tileStyle, sizeMin: .4, sizeMax: 1.7 }
const TITLE: Record<CiFigureId, string> = {
  'ci-before-after': 'WALL TIME PER WORKFLOW',
  'probe-shards': 'WHEN THE PROBE SHARDS FINISH',
  'ci-timeline': 'CI JOBS ON ONE TIME AXIS',
}

/** One of the faster-ci post's figures (#554): still, drawn once, its numbers said in the label. */
export default function FigCi({ id }: { id: CiFigureId }) {
  const theme = useThemeTokens()
  const fig = useMemo(() => CI_FIGURES[id](), [id])
  const layers = useMemo(() => () => fig.layers, [fig])
  return (
    <Panel label={TITLE[id]}>
      <div className="stage stage--wide" role="img" aria-label={fig.label}>
        <DotCanvas theme={theme} layers={layers} grid={fig.grid} style={STYLE} change={false} />
      </div>
    </Panel>
  )
}
