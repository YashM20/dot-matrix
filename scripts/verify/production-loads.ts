/**
 * No CI job or script loads the production site, or anything else the Vercel team serves, unless a person asks, and
 * then only a few pages (docs/DEPLOY.md, CDN budget). The free team has 1M CDN requests per 30 days and going over
 * pauses every project on it; on 2026-12-22 it reached 779K, almost all from our own live sweeps. Reads the sources,
 * not a list, so a new workflow or script is checked the day it lands:
 *
 *  - workflows (.github/workflows/*.yml): a job whose shell names production (the host, `vars.SITE_URL`, or an env
 *    variable set from either) runs only on workflow_dispatch, sets DOT480_PRODUCTION_LOADS, and its workflow has a
 *    dispatch input whose description gives the CDN cost. No curl, wget or lychee on production. A line that maps
 *    production to a local server ($LOCAL, localhost) is not a load, and a `KEY: value` line only defines (SITE_URL
 *    for canonicals). DOT480_PRODUCTION_LOADS itself appears only in dispatch-only jobs, as 1 to MAX_LOADS or an input;
 *  - scripts (scripts/**.ts): the production host is written only in scripts/lib/production.ts; every Node fetch
 *    that isn't to a local server or the GitHub API goes through `guardedFetch`; only scripts/lib/chrome.ts starts
 *    Chrome, with the team's hosts unresolvable; scripts/lib/cdp.ts counts each navigation; a script that runs
 *    Lighthouse plans and counts its loads;
 *  - the guard itself (scripts/lib/production.ts) refuses, counts and caps as it says, and the reader above flags
 *    the bad workflow shapes it is meant to catch.
 *
 * On its own: `pnpm exec tsx scripts/verify/production-loads.ts` (also part of `pnpm verify`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript6'
import { checker, type Assert } from '../lib/check'
import { approvedLoads, chromeHostRules, guardLoad, isTeamHost, LOADS_ENV, loadsUsed, MAX_LOADS, planLoads, PRODUCTION_HOST, PRODUCTION_ORIGIN } from '../lib/production'
import { dispatchOnly, parseWorkflow, type Workflow } from '../lib/workflow-scan'
import { summarize } from '../ci/vercel-usage'

const HOST_RE = new RegExp(PRODUCTION_HOST.replace(/\./g, '\\.'), 'i')
const LOCAL_RE = /\$\{?LOCAL\b|localhost|127\.0\.0\.1/
const RAW_LOADER = /(^|[\s;&|(])(curl|wget|lychee)\b|\/lychee\b/
const DEF = /^(-\s+)?([A-Za-z_][\w-]*):\s*(.+)$/

/** What is wrong with one workflow, as readable lines (empty when nothing is). */
export function workflowProblems(name: string, text: string): string[] {
  const wf: Workflow = parseWorkflow(text), out: string[] = []
  const yaml = [...wf.top, ...wf.jobs.flatMap(j => j.lines)].filter(l => !l.command)
  // env variables set from production, followed through other variables until nothing new turns up
  const vars = new Set<string>()
  const refs = (s: string) => HOST_RE.test(s) || /\bvars\.SITE_URL\b/.test(s) || [...vars].some(v => new RegExp(`(\\$\\{?|\\benv\\.)${v}\\b`).test(s))
  for (let grew = true; grew;) {
    grew = false
    for (const l of yaml) {
      const m = DEF.exec(l.text)
      if (m && /^[A-Z_][A-Z0-9_]*$/.test(m[2]) && !vars.has(m[2]) && refs(m[3])) { vars.add(m[2]); grew = true }
    }
  }
  const cdnInput = [...wf.inputs.values()].some(d => /\bCDN\b/.test(d))
  const capOk = (v: string) => {
    const raw = v.trim().replace(/^(['"])(.*)\1$/, '$2'), n = Number(raw)
    if (/^\d+$/.test(raw)) return n >= 1 && n <= MAX_LOADS
    const input = /inputs\.([\w-]+)/.exec(raw)?.[1]
    return !!input && /\bCDN\b/.test(wf.inputs.get(input) ?? '')
  }
  const capLine = (ls: typeof yaml) => ls.find(l => !l.command && l.text.startsWith(`${LOADS_ENV}:`))
  const topCap = capLine(wf.top)
  if (topCap && !wf.triggers.every(t => t === 'workflow_dispatch')) out.push(`${name}:${topCap.n} sets ${LOADS_ENV} for the whole workflow, which also runs on ${wf.triggers.filter(t => t !== 'workflow_dispatch').join(', ')}`)
  if (topCap && !capOk(topCap.text.slice(LOADS_ENV.length + 1))) out.push(`${name}:${topCap.n} ${LOADS_ENV} must be 1 to ${MAX_LOADS}, or an input whose description gives the CDN cost`)
  for (const job of wf.jobs) {
    const only = dispatchOnly(wf, job), cap = capLine(job.lines)
    if (cap && !only) out.push(`${name}:${cap.n} job ${job.id} sets ${LOADS_ENV} but can run on ${wf.triggers.join(', ')} (its if: ${job.if || 'none'})`)
    if (cap && !capOk(cap.text.slice(LOADS_ENV.length + 1))) out.push(`${name}:${cap.n} job ${job.id}: ${LOADS_ENV} must be 1 to ${MAX_LOADS}, or an input whose description gives the CDN cost`)
    const loads = job.lines.filter(l => l.command && refs(l.text) && !LOCAL_RE.test(l.text))
    if (!loads.length) continue
    const at = `${name}:${loads[0].n} job ${job.id} loads production (${loads[0].text.slice(0, 90)})`
    if (!only) out.push(`${at} but can run on ${wf.triggers.filter(t => t !== 'workflow_dispatch').join(', ') || 'a trigger other than a dispatch'}: make it workflow_dispatch only (if: github.event_name == 'workflow_dispatch' && ...)`)
    if (!cap && !topCap) out.push(`${at} with no cap: set ${LOADS_ENV} (1 to ${MAX_LOADS}) on the job`)
    if (!cdnInput) out.push(`${at}, and no dispatch input says what it costs: name the CDN cost in an input's description`)
    for (const l of loads.filter(x => RAW_LOADER.test(x.text))) out.push(`${name}:${l.n} job ${job.id} loads production with a raw tool, past the guard: go through a script that uses scripts/lib/production.ts`)
  }
  return out
}

/** Every `.ts` file under `dir`. */
function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : tsFiles(p)
    return /\.[cm]?ts$/.test(n) && !n.endsWith('.d.ts') ? [p] : []
  })
}

const LITERALS = new Set([ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral, ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail, ts.SyntaxKind.RegularExpressionLiteral])
const SPAWNS = /^(spawn|spawnSync|execFile|execFileSync|exec|execSync)$/
const SAFE_FETCH = /^[`'"](https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/])|GITHUB_API_URL/

/** What is wrong with one script (`file` repo-relative, forward slashes). */
export function scriptProblems(file: string, text: string): string[] {
  if (file === 'scripts/lib/production.ts') return []
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true), out: string[] = []
  const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
  let localFetch = false
  const calls: ts.CallExpression[] = []
  const visit = (n: ts.Node) => {
    if (LITERALS.has(n.kind) && HOST_RE.test(n.getText(sf).replace(/\\/g, ''))) out.push(`${file}:${line(n)} writes the production host: import PRODUCTION_ORIGIN from scripts/lib/production.ts (and load it only through its guard)`)
    if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isFunctionDeclaration(n)) && n.name && ts.isIdentifier(n.name) && n.name.text === 'fetch') localFetch = true
    if (ts.isCallExpression(n)) calls.push(n)
    ts.forEachChild(n, visit)
  }
  visit(sf)
  for (const c of calls) {
    const callee = c.expression.getText(sf), first = c.arguments[0]?.getText(sf) ?? ''
    if ((callee === 'fetch' && !localFetch) || callee === 'globalThis.fetch') {
      if (!SAFE_FETCH.test(first)) out.push(`${file}:${line(c)} fetch(${first.slice(0, 40)}) can reach any host: use guardedFetch from scripts/lib/production.ts`)
    }
    if (SPAWNS.test(callee.replace(/^.*\./, '')) && (/^\w*chrome\w*$/i.test(first) || /\bfindChrome\(/.test(first)) && file !== 'scripts/lib/chrome.ts') out.push(`${file}:${line(c)} starts Chrome itself: use startChrome (scripts/lib/chrome.ts), which keeps the Vercel team's hosts unresolvable`)
  }
  if (/--chrome-flags/.test(text) && !(/\bplanLoads\(/.test(text) && /\bguardLoad\(/.test(text))) out.push(`${file} runs Lighthouse without planLoads and guardLoad (scripts/lib/production.ts)`)
  return out
}

export async function productionLoadChecks(assert: Assert) {
  const root = process.cwd(), wfDir = join(root, '.github/workflows')
  const workflows = readdirSync(wfDir).filter(f => /\.ya?ml$/.test(f))
  for (const f of workflows) {
    const p = workflowProblems(`.github/workflows/${f}`, readFileSync(join(wfDir, f), 'utf8'))
    assert(`cdn: ${f} loads production only on a capped manual dispatch`, p.length === 0, p.join('\n    '))
  }
  const scripts = tsFiles(join(root, 'scripts')).map(p => relative(root, p).replace(/\\/g, '/'))
  const sp = scripts.flatMap(f => scriptProblems(f, readFileSync(join(root, f), 'utf8')))
  assert(`cdn: no script in scripts/ (${scripts.length} files) reaches production past scripts/lib/production.ts`, sp.length === 0, sp.join('\n    '))
  const src = (f: string) => readFileSync(join(root, f), 'utf8')
  assert('cdn: every Chrome a probe starts has the Vercel team\'s hosts unresolvable (scripts/lib/chrome.ts)', /--host-resolver-rules=\$\{chromeHostRules\(\)\}/.test(src('scripts/lib/chrome.ts')))
  assert('cdn: scripts/lib/cdp.ts counts every navigation against the approved loads', /Page\.navigate[\s\S]{0,200}guardLoad\(params\.url\)/.test(src('scripts/lib/cdp.ts')))

  // the guard
  const env = process.env[LOADS_ENV]
  try {
    assert('cdn guard: the site, other reactopia.me sites and *.vercel.app are the team\'s; local and other hosts are not',
      isTeamHost(PRODUCTION_ORIGIN + '/x') && isTeamHost('https://yash.reactopia.me/r/') && isTeamHost('https://dot-matrix-abc.vercel.app/') && !isTeamHost('http://localhost:4317/') && !isTeamHost('http://127.0.0.1:9/') && !isTeamHost('https://example.com/') && !isTeamHost('/relative'))
    const refused = (f: () => void) => { try { f(); return false } catch (e) { return (e as Error).name === 'ProductionRefused' } }
    delete process.env[LOADS_ENV]
    assert('cdn guard: without approval a production load is refused, a local one passes', refused(() => guardLoad(PRODUCTION_ORIGIN)) && !refused(() => guardLoad('http://localhost:1/')))
    const seen = [0, 21, -1, 2.5].map(v => approvedLoads({ [LOADS_ENV]: String(v) }))
    assert(`cdn guard: ${LOADS_ENV} counts only from 1 to ${MAX_LOADS}`, seen.every(n => n === 0) && approvedLoads({ [LOADS_ENV]: '20' }) === 20, seen.join(','))
    process.env[LOADS_ENV] = '3'
    const before = loadsUsed()
    assert('cdn guard: a planned run over what is approved fails up front', refused(() => planLoads(PRODUCTION_ORIGIN, 4)) && !refused(() => planLoads(PRODUCTION_ORIGIN, 3)))
    const takes = [1, 2, 3, 4].map(() => !refused(() => guardLoad(`${PRODUCTION_ORIGIN}/`)))
    assert('cdn guard: each load uses one of the approved, the one past them is refused', takes.join() === 'true,true,true,false' && loadsUsed() - before === 3, takes.join())
    assert('cdn guard: Chrome resolves no team host, and with approval only the production host', !chromeHostRules({}).includes('EXCLUDE') && /MAP \*\.reactopia\.me ~NOTFOUND/.test(chromeHostRules({})) && /MAP \*\.vercel\.app ~NOTFOUND/.test(chromeHostRules({})) && chromeHostRules({ [LOADS_ENV]: '2' }).startsWith(`EXCLUDE ${PRODUCTION_HOST},`))
  } finally {
    if (env === undefined) delete process.env[LOADS_ENV]; else process.env[LOADS_ENV] = env
  }

  // the reader catches the shapes it is for
  const head = (on: string) => `name: t\non:\n${on}\nenv:\n  ORIGIN: ${PRODUCTION_ORIGIN}\njobs:\n`
  const dispatch = `  workflow_dispatch:\n    inputs:\n      live:\n        description: 'Audit production, about 200 CDN requests a page'\n`
  const job = (id: string, extra: string, run: string) => `  ${id}:\n    runs-on: ubuntu-latest\n${extra}    steps:\n      - name: go\n        run: |\n          ${run}\n`
  const cases: [string, string, boolean][] = [
    ['a scheduled curl of production', head('  schedule:\n    - cron: "0 0 * * *"\n' + dispatch) + job('a', '', `curl -s ${PRODUCTION_ORIGIN}/`), true],
    ['a push job that loads production through an env variable', head('  push:\n' + dispatch) + job('a', '', './node_modules/.bin/tsx scripts/ci/lighthouse.ts --base "$ORIGIN/"'), true],
    ['a dispatch job with no cap', head(dispatch) + job('a', '', 'tsx scripts/ci/lighthouse.ts --base "$ORIGIN/"'), true],
    ['a push workflow that sets the loads variable', head('  push:\n' + dispatch) + job('a', `    env:\n      ${LOADS_ENV}: '5'\n`, 'echo hi'), true],
    ['a cap over the most', head(dispatch) + job('a', `    env:\n      ${LOADS_ENV}: '50'\n`, 'tsx scripts/ci/lighthouse.ts --base "$ORIGIN/"'), true],
    ['a job that needs a dispatch-only job but runs always()', head('  push:\n' + dispatch) + job('b', "    if: github.event_name == 'workflow_dispatch'\n", 'echo') + job('a', `    needs: b\n    if: always()\n    env:\n      ${LOADS_ENV}: '5'\n`, 'tsx x.ts --base "$ORIGIN/"'), true],
    ['a capped dispatch job', head('  push:\n' + dispatch) + job('a', `    if: github.event_name == 'workflow_dispatch' && inputs.live\n    env:\n      ${LOADS_ENV}: '12'\n`, 'tsx scripts/ci/lighthouse.ts --base "$ORIGIN/" --routes /'), false],
    ['a build that only names production for canonicals, and a link check mapped to a local server', head('  push:\n' + dispatch) + job('a', `    env:\n      SITE_URL: \${{ env.ORIGIN }}\n      LOCAL: http://localhost:4321\n`, 'vite build && lychee --remap "^$ORIGIN $LOCAL" pages.txt'), false],
  ]
  const wrong = cases.filter(([, text, bad]) => (workflowProblems('t.yml', text).length > 0) !== bad).map(([what, text]) => `${what}: ${workflowProblems('t.yml', text).join('; ') || 'nothing flagged'}`)
  assert(`cdn reader: flags the ${cases.filter(c => c[2]).length} bad workflow shapes and passes the ${cases.filter(c => !c[2]).length} good ones`, wrong.length === 0, wrong.join('\n    '))
  const sc: [string, string, boolean][] = [
    ['the host in a string', `const u = 'https://${PRODUCTION_HOST}/'`, true],
    ['the host in a regex', `const r = /${PRODUCTION_HOST.replace(/\./g, '\\.')}/`, true],
    ['the host in a comment only', `// see https://${PRODUCTION_HOST}/\nconst a = 1`, false],
    ['fetch of a given URL', 'const base = process.argv[2]\nawait fetch(base)', true],
    ['guardedFetch of a given URL', 'const base = process.argv[2]\nawait guardedFetch(base)', false],
    ['fetch of a local server', 'await fetch(`http://127.0.0.1:${port}/json/list`)', false],
    ['fetch inside page code', "await js(`fetch(location.href)`)", false],
    ['spawning Chrome directly', "const chrome = findChrome()\nspawn(chrome, ['about:blank'])", true],
  ]
  const sWrong = sc.filter(([, text, bad]) => (scriptProblems('scripts/x.ts', text).length > 0) !== bad).map(([what]) => what)
  assert(`cdn reader: flags the ${sc.filter(c => c[2]).length} bad script shapes and passes the ${sc.filter(c => !c[2]).length} good ones`, sWrong.length === 0, sWrong.join(', '))

  // the alarm (scripts/ci/vercel-usage.ts) adds up each day's cached and uncached requests, and nothing else
  const day = (date: string, hit: number | null, miss: number | null) => ({ date: `${date}T00:00:00.000Z`, request_hit_count: hit, request_miss_count: miss, monitoring_metric_count: 9e9, function_invocation_timeout_count: 861 })
  const u = summarize({ data: [day('2026-12-16', 300_000, 1000), day('2026-12-17', 250_000, 9000), day('2026-12-18', null, null)] })
  const levels = [0.49, 0.5, 0.79, 0.8].map(x => summarize({ data: [day('2026-12-20', x * 1_000_000, 0)] }).level)
  assert('cdn alarm: sums hits and misses only, warns at 50 % and alarms at 80 % of 1M', u.requests === 560_000 && u.days === 2 && u.level === 'warn' && levels.join() === 'ok,warn,warn,alarm', `${u.requests} over ${u.days} days, ${u.level}; ${levels.join()}`)
  // a reply without the counts must read as no days, which fails the run, never as 0 % used
  assert('cdn alarm: a reply without request counts has no days', summarize({}).days === 0 && summarize({ data: [{ date: '2026-12-20' }] }).days === 0)
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/verify/production-loads.ts')) {
  const { assert, done } = checker('production loads')
  await productionLoadChecks(assert)
  done()
}
