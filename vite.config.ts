import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { sizeModules } from './scripts/site/size-modules.ts'
import { chunkGraph } from './scripts/site/chunk-graph.ts'
import { isInputLayer } from './scripts/site/input-layer.ts'
import { blogFacts } from './scripts/site/blog-meta.ts'
import { releases } from './src/changelog.ts'
import { liveReleases, tagSince } from './src/widgets/fresh.ts'
import { ADDED, UPDATED } from './src/widgets/freshReleases.ts'
import { postModule } from './src/blog/prepare.ts'

/**
 * After a production build: OG images + per-board crawler pages (scripts/site/postbuild.ts), then the SEO step
 * (scripts/site/seo.ts: crawlable roots, sitemap, robots, 404; docs/DEPLOY.md).
 * Runs in a child `node --import tsx` so the config process never loads every board. `SITE_POSTBUILD=0` skips it.
 */
function sitePostbuild(): Plugin {
  return {
    name: 'site-postbuild',
    apply: 'build',
    closeBundle() {
      if (process.env.SITE_POSTBUILD === '0' || !existsSync('dist/index.html')) return
      execFileSync(process.execPath, ['--import', 'tsx', 'scripts/site/postbuild.ts'], { stdio: 'inherit' })
      // then the SEO step over postbuild's pages: crawlable roots, JSON-LD, sitemap.xml, robots.txt, 404.html (issue #146)
      execFileSync(process.execPath, ['--import', 'tsx', 'scripts/site/seo.ts'], { stdio: 'inherit' })
    },
  }
}

/**
 * Worker build only: boards whose cards are all main-thread only (pond, physics) and the workshop board's two (`workshop-ice.ts`, `workshop-kintsugi.ts`), resolve to a stub, so their code never
 * ships in the worker's chunks and the worker never fetches it. A card the worker doesn't know gets an error reply and
 * samples on the main thread, which is what those cards ask for anyway (docs/living-matter/L-pond.md §L1 "Worker bundle",
 * F0-foundation.md §7 R13).
 */
function mainThreadOnly(stubs: Record<string, string>): Plugin {
  return {
    name: 'main-thread-only',
    enforce: 'pre',
    resolveId(source, importer) {
      for (const [from, to] of Object.entries(stubs)) if (source.endsWith(from) && importer) return fileURLToPath(new URL(to, import.meta.url))
      return null
    },
  }
}

/**
 * Worker build only: the eager registry (`src/widgets/index.ts`, which the MAKE editor's frames reach through the
 * studio, #19) resolves to a registry-backed stand-in, so the worker loads only the boards a frame names. Kept out of
 * the `mainThreadOnly` map: scripts/desk.ts reads that map as the list of main-thread-only boards and cards.
 */
function workerRegistry(): Plugin {
  const to = fileURLToPath(new URL('./src/widgets/worker-index.ts', import.meta.url))
  return { name: 'worker-registry', enforce: 'pre', resolveId: (source, importer) => (source.endsWith('/widgets') && importer ? to : null) }
}

/**
 * The blog's build-time facts (scripts/site/blog-meta.ts) as `virtual:blog-meta` (src/blog/virtual.d.ts): prose words
 * per post (reading time) and which hero images exist in public/og/blog/ with their alt text. The posts' text stays out of the index chunk.
 */
function blogMeta(): Plugin {
  const ID = 'virtual:blog-meta', RID = '\0' + ID
  return {
    name: 'blog-meta',
    resolveId: id => (id === ID ? RID : null),
    load(id) {
      if (id !== RID) return null
      // absolute: a relative Windows path reached import analysis as an import
      return `export default ${JSON.stringify(blogFacts(f => this.addWatchFile(resolve(f))))}`
    },
  }
}

/**
 * The card tags' release lists (src/widgets/freshReleases.ts) without the releases whose tags have expired (#785): nothing
 * in the browser can show them, and the lists grow with every release. Node checks read the file whole.
 */
function freshData(): Plugin {
  return {
    name: 'fresh-data',
    enforce: 'pre',
    load(id) {
      if (!/[\\/]src[\\/]widgets[\\/]freshReleases\.ts$/.test(id)) return null
      const since = tagSince(releases.map(r => r.version))
      return { code: `export const ADDED = ${JSON.stringify(liveReleases(ADDED, since))}, UPDATED = ${JSON.stringify(liveReleases(UPDATED, since))}`, moduleType: 'js' }
    },
  }
}

/**
 * A markdown post as ready-made data (#751): `docs/blog/<slug>.md?post` is the post parsed and its code coloured at
 * build time (src/blog/prepare.ts), so opening a post in the browser runs neither the parser nor the highlighter.
 */
function blogPosts(): Plugin {
  return {
    name: 'blog-posts',
    enforce: 'pre',
    load(id) {
      const [file, query] = id.split('?')
      if (query !== 'post' || !file.endsWith('.md')) return null
      return { code: postModule(readFileSync(file, 'utf8')), moduleType: 'js' }
    },
  }
}

/**
 * Dev and preview: the blog's paths (`/blog/`, `/blog/<slug>/`) and the essay's old ones (`/essay`, `/essay/`,
 * `/essay.html`) serve blog.html, as vercel.json does in production (there the essay's old paths redirect), and
 * `/privacy/` and `/terms/` serve their pages, so the probes (scripts/site/nav.ts) see what production serves.
 */
function blogRoutes(): Plugin {
  const rewrite = (preview: boolean) => (req: { url?: string }, _res: unknown, next: () => void) => {
    const [path, query] = (req.url ?? '').split(/\?(.*)/s)
    // preview serves a built post page (dist/blog/<slug>/index.html) as Vercel does: files before rewrites
    if (preview && /^\/blog(\/[^.]*)?$/.test(path) && existsSync(join('dist', path, 'index.html'))) req.url = `${path.replace(/\/?$/, '/')}index.html${query ? `?${query}` : ''}`
    else if (/^\/blog(\/[^.]*)?$/.test(path) || /^\/essay(\/|\.html)?$/.test(path)) req.url = `/blog.html${query ? `?${query}` : ''}`
    // the lab's page (`/lab`, `/lab/`); its files (`/lab/motion-lab.html`) are served as they are
    else if (/^\/lab\/?$/.test(path)) req.url = `/lab.html${query ? `?${query}` : ''}`
    // the legal pages with a trailing slash, as vercel.json rewrites them (without one, Vite finds the .html itself)
    else if (/^\/(privacy|terms)\/$/.test(path)) req.url = `${path.slice(0, -1)}.html${query ? `?${query}` : ''}`
    next()
  }
  return { name: 'blog-routes', configureServer: s => { s.middlewares.use(rewrite(false)) }, configurePreviewServer: s => { s.middlewares.use(rewrite(true)) } }
}

/**
 * Dev and preview have no API functions: `/api/*` answers 404, as production does with likes not set up, instead of
 * the SPA's index.html. The like button (on by default) then stays hidden in local runs and the probes.
 */
function noApi(): Plugin {
  const answer = (req: { url?: string }, res: { statusCode: number; end: () => void }, next: () => void) => {
    if (!/^\/api(\/|\?|$)/.test(req.url ?? '')) { next(); return }
    res.statusCode = 404
    res.end()
  }
  return { name: 'no-api', configureServer: s => { s.middlewares.use(answer) }, configurePreviewServer: s => { s.middlewares.use(answer) } }
}

// extra HTML entries ship as their own pages when present (the blog, with the essay as a post: docs/WEB-PLAN.md §1)
// privacy.html + terms.html: static legal pages, no JS (vercel.json rewrites /privacy and /terms to them)
const pages = ['blog.html', 'lab.html', 'privacy.html', 'terms.html'].filter(f => existsSync(f))

const compiler = reactCompilerPreset(), compilerPlugin = fileURLToPath(import.meta.resolve('babel-plugin-react-compiler'))

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    // The React Compiler, in up to 4 worker threads (#544: one thread spent 18 s of a 20 s build in it). A worker gets
    // its options by structured clone, so the preset names its plugin by path instead of the factory reactCompilerPreset() returns.
    // src/engine and src/widgets hold no components or hooks (the engine stays framework-free), so babel skips them:
    // they were two thirds of its input and it only reprinted them.
    babel({ parallel: true, exclude: [/[\\/]node_modules[\\/]/, /[\\/]src[\\/](engine|widgets)[\\/]/], presets: [{ ...compiler, preset: { plugins: [[compilerPlugin, {}]] } }] }),
    blogMeta(),
    blogPosts(),
    freshData(),
    blogRoutes(),
    noApi(),
    sitePostbuild(),
    sizeModules(),
    chunkGraph(),
  ],
  // card tags (#498, src/widgets/fresh.ts): the oldest release whose cards still carry NEW or UPDATED, from the release list
  define: { __TAG_SINCE__: JSON.stringify(tagSince(releases.map(r => r.version))) },
  // agent worktrees live under .claude/ — don't let their edits reload this checkout's dev server
  server: { watch: { ignored: ['**/.claude/**'] } },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // ES worker chunks: the sample worker loads one board chunk per card (`import()` through the manifest) instead of
  // shipping every board; its chunks are `wk-*` so they never collide with the page's chunks (`size.ts --worker`)
  worker: {
    format: 'es',
    plugins: () => [mainThreadOnly({ '/boards/pond/index': './src/widgets/boards/pond/worker-stub.ts', '/boards/physics': './src/widgets/boards/physics-worker-stub.ts', '/workshop-ice': './src/widgets/boards/workshop-ice-worker-stub.ts', '/workshop-kintsugi': './src/widgets/boards/workshop-kintsugi-worker-stub.ts', '/boards/tree': './src/widgets/boards/tree-worker-stub.ts', '/boards/frames': './src/widgets/boards/frames-worker-stub.ts', '/boards/arcade': './src/widgets/boards/arcade-worker-stub.ts', '/boards/optics': './src/widgets/boards/optics-worker-stub.ts', '/boards/desk': './src/widgets/boards/desk-worker-stub.ts', '/light-sector': './src/widgets/boards/light-sector-worker-stub.ts' }), workerRegistry()],
    rolldownOptions: { output: { chunkFileNames: 'assets/wk-[name]-[hash].js' } },
  },
  build: {
    rolldownOptions: {
      ...(pages.length ? { input: { main: 'index.html', ...Object.fromEntries(pages.map(f => [f.replace(/\.html$/, ''), f])) } } : {}),
      // the card input layer in one chunk (scripts/site/input-layer.ts). Only its own modules: with their dependencies
      // (the default) the group would take DotCanvas, the clock and React with it, and first load would import it
      output: { codeSplitting: { groups: [{ name: 'input-layer', test: isInputLayer, includeDependenciesRecursively: false }] } },
    },
  },
})
