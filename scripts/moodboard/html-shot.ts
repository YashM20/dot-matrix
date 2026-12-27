/** Renders HTML files to PNG (1600x900 at 2x). Usage: pnpm exec tsx scripts/moodboard/html-shot.ts <out-dir> <a.html> [b.html...] */
import { basename, resolve } from 'node:path'
import { launch, sleep } from '../lib/cdp'

const [outDir, ...files] = process.argv.slice(2)
const p = await launch(1600, 900, { flags: { make: null, lab: null }, testHooks: false })
await p.cdp('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
for (const f of files) {
  await p.cdp('Page.navigate', { url: 'file:///' + resolve(f).replace(/\\/g, '/') })
  await sleep(1200)
  const out = resolve(outDir, basename(f).replace(/\.html$/, '.png'))
  await p.shot(out)
  console.log('wrote', out)
}
await p.close()
process.exit(0)
