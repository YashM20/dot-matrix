/**
 * The `?` help sheet (#35, UX U5, docs/UX-PLAN.md §5.5): the Pro switch, then every key and URL from the one registry
 * (src/site/shortcuts.ts, which ABOUT and the shell's `help keys` read too). A lazy chunk, like the palette and the
 * shell: `?`, the dock's help button or TOOLS › HELP open it. A bottom sheet on every pointer (`Sheet`): a modal
 * dialog, so focus stays inside, and Escape, DONE, Back, a tap above it or a drag down closes it.
 */
import { Sheet } from '../Sheet'
import { KeyTables } from '../KeyTables'
import { useFlag } from '../../site/useFlag'
import { ProSwitch } from './ProSwitch'

export function HelpSheet({ onClose }: { onClose: () => void }) {
  const make = useFlag('make')
  return <Sheet label="HELP" onClose={onClose} className="help-sheet">
    <div className="tools-grid"><ProSwitch /></div>
    <div className="about-cols"><KeyTables make={make} /></div>
  </Sheet>
}
