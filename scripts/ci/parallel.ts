/**
 * Runs several commands at once and prints each one's output whole when it ends, so a CI step that used to run them
 * in a row takes as long as the slowest (#544). Exits 1 if any command failed, after all of them ran, and names them.
 *
 *   tsx scripts/ci/parallel.ts --script check:static   the parts of a package.json script joined by `&&`
 *   tsx scripts/ci/parallel.ts -- "cmd one" "cmd two"  the commands given
 *   tsx scripts/ci/parallel.ts --script check:static -- "cmd"   both
 *
 * `--script` reads the parts from package.json, so CI and `pnpm check:static` can't drift apart.
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { delimiter, resolve } from 'node:path'

const argv = process.argv.slice(2), dash = argv.indexOf('--')
const name = argv[0] === '--script' ? argv[1] : undefined
const script = name === undefined ? [] : (JSON.parse(readFileSync('package.json', 'utf8')).scripts?.[name] as string | undefined)?.split('&&').map(s => s.trim()).filter(Boolean)
const commands = [...(script ?? []), ...(dash < 0 ? [] : argv.slice(dash + 1))]
if (!script || !commands.length || (name === undefined && dash !== 0)) {
  console.error(!script ? `parallel: package.json has no script "${name}"` : 'usage: parallel.ts [--script <name>] [-- <command> <command> ...]')
  process.exit(1)
}
if (script.some(c => /\|\||[;|&]/.test(c))) {
  console.error(`parallel: "${name}" has a part with ||, |, ; or & in it; only plain parts joined by && can run apart`)
  process.exit(1)
}

// package.json scripts find their tools in node_modules/.bin, as `pnpm run` gives them
const env = { ...process.env, PATH: [resolve('node_modules/.bin'), process.env.PATH].join(delimiter) }
const t0 = performance.now()
const results = await Promise.all(commands.map(cmd => new Promise<{ cmd: string; code: number }>(done => {
  const child = spawn(cmd, { shell: true, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', d => { out += d })
  child.stderr.on('data', d => { out += d })
  child.on('close', (code, signal) => {
    const ok = code === 0
    process.stdout.write(`\n── ${ok ? '✓' : '✗'} ${cmd} (${((performance.now() - t0) / 1000).toFixed(1)} s)\n${out}`)
    done({ cmd, code: code ?? (signal ? 1 : 0) })
  })
  child.on('error', e => { out += String(e) })
})))
const failed = results.filter(r => r.code !== 0)
console.log(`\nparallel: ${results.length - failed.length}/${results.length} passed in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
if (failed.length) {
  console.error(`failed: ${failed.map(r => `${r.cmd} (exit ${r.code})`).join(', ')}`)
  process.exit(1)
}
