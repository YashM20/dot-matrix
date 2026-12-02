/**
 * The visible Pro switch (#35, docs/UX-PLAN.md §5.5): a TOOLS tile on phones and the first row of the `?` help sheet.
 * Pro (src/site/pro.ts) lists the engine rows in the palette (renderer, worker, the fps meter), shows each card's raw id
 * next to its name there, and opens MAKE's More folds. It persists in this browser; another tab follows.
 */
import { useSyncExternalStore } from 'react'
import { isPro, setPro, subscribePro } from '../../site/pro'
import { toast } from '../xray/store'

/** `onFlip`: TOOLS closes its sheet, like its other switches; the help sheet stays open and the row shows the change. */
export function ProSwitch({ onFlip }: { onFlip?: () => void }) {
  const pro = useSyncExternalStore(subscribePro, isPro, () => false)
  const flip = () => {
    setPro(!pro)
    toast(pro ? 'pro off' : 'pro on: search lists the renderer, worker and fps rows, and card ids')
    onFlip?.()
  }
  return <button type="button" className="tool-pro" role="switch" aria-checked={pro} onClick={flip}>
    <b>PRO</b><span>Engine rows and card ids in search</span>
  </button>
}
