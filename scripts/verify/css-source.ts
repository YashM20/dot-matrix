/**
 * A stylesheet's text as the build sees it: its local `@import './part.css'` lines replaced by the parts' text, in
 * order, the way Vite inlines them into one sheet. Checks that read a split stylesheet's rules as text (card-rail,
 * card-meta: src/components/widget/WidgetPage.css, #76) read it through this, so they see every part.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function cssSource(file: string): string {
  return readFileSync(file, 'utf8').replace(/^@import\s+['"](\.{1,2}\/[^'"]+\.css)['"];[^\S\n]*\n?/gm, (_, rel: string) => {
    const part = cssSource(join(dirname(file), rel))
    return part.endsWith('\n') ? part : `${part}\n`
  })
}
