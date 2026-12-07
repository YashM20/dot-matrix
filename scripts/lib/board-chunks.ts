/**
 * The board chunks of a page build: the chunks the board manifest's loaders (src/widgets/manifest.ts) fetch with
 * `import()`. The bundler may give the manifest its own `manifest-*` chunk or fold it into the entry (vite 8.4 does,
 * #556), so the loader chunk is found by content: the page chunk that `import()`s a chunk named after every board
 * module (`boards/pond/index` → `pond-<hash>.js`). Used by scripts/site/chunks-browser.ts and scripts/ci/shots.ts.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Board chunk file names in `assets` (`dist/assets` by default); throws when no chunk loads every board. */
export function boardChunks(assets = 'dist/assets'): string[] {
  const dynImports = (f: string) => [...readFileSync(join(assets, f), 'utf8').matchAll(/import\([`"']\.\/([^`"']+\.js)[`"']\)/g)].map(m => m[1])
  const names = [...readFileSync('src/widgets/manifest.ts', 'utf8').matchAll(/import\('\.\/boards\/([\w/-]+)'\)/g)]
    .map(m => m[1].split('/').filter(s => s !== 'index').pop()!)
  if (!names.length) throw new Error('no board loaders found in src/widgets/manifest.ts')
  const boardOf = (chunk: string) => names.find(n => chunk.startsWith(`${n}-`) && /^-[\w-]{8}\.js$/.test(chunk.slice(n.length)))
  // `wk-*` are the sample worker's chunks: it loads its own copies of the boards
  const loader = readdirSync(assets).filter(f => f.endsWith('.js') && !f.startsWith('wk-')).find(f => {
    const loaded = new Set(dynImports(f).map(boardOf))
    return names.every(n => loaded.has(n))
  })
  if (!loader) throw new Error(`no chunk in ${assets} loads every board: run \`pnpm build\` first`)
  return [...new Set(dynImports(loader).filter(boardOf))]
}
