/**
 * The key and URL tables from the one registry (src/site/shortcuts.ts `keySections`): ABOUT shows them, and so does the
 * `?` help sheet (palette/HelpSheet.tsx, #35), so the two can't drift. Each table is a `<dl>`: the keys, then what they do.
 */
import { keySections } from '../site/shortcuts'
import { KeyWords } from './KeyWords'

export function KeyTables({ make, count }: { make: boolean; count?: number }) {
  const list = keySections(make), shown = count === undefined ? list : list.slice(0, count)
  return <>{shown.map(s => <div key={s.title} className="about-keys">
    <h3>{s.title}</h3>
    <dl>{s.rows.map(r => <div key={r.keys}><dt><kbd>{s.spoken ? <KeyWords keys={r.keys} /> : r.keys}</kbd></dt><dd>{r.does}</dd></div>)}</dl>
  </div>)}</>
}
