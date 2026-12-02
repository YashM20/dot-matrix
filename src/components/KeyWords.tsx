/**
 * A keycap's text that a screen reader says as words (#411): the symbols stay on screen and are hidden from readers,
 * which hear `keyWords` instead ("⇧X" as "Shift X", "← →" as "Left Right"). Keys that are already words render as is.
 * Goes inside a `<kbd>` or a `<dt>`: an `aria-label` there is not read, as neither has a role that takes a name.
 */
import { keyWords } from '../site/keys'

export function KeyWords({ keys }: { keys: string }) {
  const words = keyWords(keys)
  return words === keys ? <>{keys}</> : <><span aria-hidden="true">{keys}</span><span className="sr-only">{words}</span></>
}
