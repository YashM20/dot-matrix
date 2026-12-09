/**
 * Bundle the hosted MCP server (`src/http-entry.ts`) and everything it imports (the engine, the widgets, the
 * author scripts, the MCP SDK, zod) into one ES module for the `/mcp` Vercel function. Vercel compiles function
 * files with tsc and doesn't bundle them, so they can't import `src/` or `mcp/` directly.
 *
 *   tsx scripts/bundle-http.ts            → ../api/_lib/gen/mcp.mjs (gitignored; the deploy builds it)
 *   tsx scripts/bundle-http.ts <out.mjs>  → somewhere else (the tests)
 *
 * Needs `dist/heartbeat.html`: `pnpm bundle` runs build-view first.
 */
import { build } from 'esbuild'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(process.argv[2] ?? join(root, '..', 'api', '_lib', 'gen', 'mcp.mjs'))
if (!existsSync(join(root, 'dist', 'heartbeat.html'))) throw new Error('dist/heartbeat.html missing: run `pnpm build` first')

const r = await build({
  entryPoints: [join(root, 'src', 'http-entry.ts')],
  outfile: out, bundle: true, format: 'esm', platform: 'node', target: 'node20',
  minify: true, legalComments: 'none', charset: 'utf8', loader: { '.html': 'text' }, metafile: true,
  // a CommonJS dependency that calls require() still finds Node's built-ins inside an ES module
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
})
const bytes = Object.values(r.metafile.outputs)[0]?.bytes ?? 0
console.log(`built ${out} (${(bytes / 1024 / 1024).toFixed(2)} MB)`)
