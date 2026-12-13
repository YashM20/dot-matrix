/**
 * The `?` help sheet (#35, UX U5, docs/UX-PLAN.md §5.5): the Pro switch, then every key and URL from the one registry
 * (src/site/shortcuts.ts, which ABOUT and the shell's `help keys` read too). A lazy chunk, like the palette and the
 * shell: `?`, the dock's help button or TOOLS › HELP open it. A bottom sheet on every pointer (`Sheet`): a modal
 * dialog, so focus stays inside, and Escape, DONE, Back, a tap above it or a drag down closes it.
 */
import { startTransition, useEffect, useState } from 'react'
import { Sheet } from '../Sheet'
import { KeyTables } from '../KeyTables'
import { useFlag } from '../../site/useFlag'
import { ProSwitch } from './ProSwitch'

export function HelpSheet({ onClose }: { onClose: () => void }) {
  const make = useFlag('make')
  // Paint the Pro switch and keyboard shortcuts on the first frame; mount URL and shell tables on the next frame (#683).
  const [full, setFull] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => startTransition(() => setFull(true)))
    return () => cancelAnimationFrame(id)
  }, [])
  return <Sheet label="HELP" onClose={onClose} className="help-sheet" modal={false}>
    <div className="tools-grid"><ProSwitch /></div>
    <div className="about-cols">{full ? <KeyTables make={make} /> : <KeyTables make={make} count={1} />}</div>
  </Sheet>
}
