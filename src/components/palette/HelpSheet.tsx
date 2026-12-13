/**
 * The `?` help sheet (#35, UX U5, docs/UX-PLAN.md §5.5): the Pro switch, then every key and URL from the one registry
 * (src/site/shortcuts.ts, which ABOUT and the shell's `help keys` read too). A lazy chunk, like the palette and the
 * shell: `?`, the dock's help button or TOOLS › HELP open it. A bottom sheet on every pointer (`Sheet`): a modal
 * dialog, so focus stays inside, and Escape, DONE, Back, a tap above it or a drag down closes it.
 */
import { useEffect, useState } from 'react'
import { Sheet } from '../Sheet'
import { KeyTables } from '../KeyTables'
import { useFlag } from '../../site/useFlag'
import { ProSwitch } from './ProSwitch'

function HelpBody() {
  const make = useFlag('make')
  return <>
    <div className="tools-grid"><ProSwitch /></div>
    <div className="about-cols"><KeyTables make={make} /></div>
  </>
}

export function HelpSheet({ onClose, opener, deferFocus = false }: { onClose: () => void; opener?: HTMLElement | null; deferFocus?: boolean }) {
  // Paint only the sheet frame on frame 1; mount ProSwitch and shortcut tables right after first paint before scroll-in (#683).
  const [full, setFull] = useState(false)
  useEffect(() => {
    let timer = 0
    const id = requestAnimationFrame(() => { timer = window.setTimeout(() => { timer = 0; setFull(true) }, 0) })
    return () => { cancelAnimationFrame(id); if (timer) window.clearTimeout(timer) }
  }, [])
  return <Sheet label="HELP" onClose={onClose} className="help-sheet" modal={false} opener={opener} deferFocus={deferFocus} ready={full}>
    {full && <HelpBody />}
  </Sheet>
}
