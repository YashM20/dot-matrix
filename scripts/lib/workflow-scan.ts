/**
 * A small reader for GitHub workflow files, enough for scripts/verify/production-loads.ts to tell which jobs run on
 * which triggers and which lines are shell commands. No YAML library (scripts/ adds no dependency): it reads the
 * shape our workflows use, two-space indents, `on:` and `jobs:` at the top, a job's keys at four spaces.
 */

export interface WfLine { n: number; indent: number; text: string; command: boolean }
export interface Job { id: string; if: string; needs: string[]; lines: WfLine[] }
export interface Workflow { triggers: string[]; inputs: Map<string, string>; top: WfLine[]; jobs: Job[] }

/** The line without its comment: a `#` at the start or after a space, outside quotes. */
export function stripComment(line: string): string {
  let q = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) { if (c === q) q = ''; continue }
    if (c === '"' || c === "'") q = c
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).replace(/\s+$/, '')
  }
  return line.replace(/\s+$/, '')
}

const indentOf = (s: string) => s.length - s.trimStart().length
const unwrap = (s: string) => s.trim().replace(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/, '$1').replace(/^(['"])(.*)\1$/, '$2')

/** Every line with its indent and whether it is shell (inside or on a `run:`). Comments go; a run block's own lines keep theirs out too. */
function lines(text: string): WfLine[] {
  const out: WfLine[] = []
  let runAt = -1
  text.replace(/\r/g, '').split('\n').forEach((raw, i) => {
    const t = stripComment(raw)
    if (!t.trim()) return
    const indent = indentOf(t)
    if (runAt >= 0 && indent > runAt) { out.push({ n: i + 1, indent, text: t.trim(), command: true }); return }
    runAt = -1
    const run = /^(-\s+)?run:\s*(.*)$/.exec(t.trim())
    if (run && /^[|>][-+]?$/.test(run[2])) runAt = indent
    out.push({ n: i + 1, indent, text: t.trim(), command: !!run && !/^[|>]/.test(run[2]) })
  })
  return out
}

/** The lines of the block under `start` (more indented than it). */
const blockAfter = (ls: WfLine[], start: number) => {
  const end = ls.findIndex((l, i) => i > start && l.indent <= ls[start].indent)
  return ls.slice(start + 1, end < 0 ? ls.length : end)
}

export function parseWorkflow(text: string): Workflow {
  const ls = lines(text)
  const topKey = (k: string) => ls.findIndex(l => l.indent === 0 && new RegExp(`^['"]?${k}['"]?:`).test(l.text))
  const on = topKey('on')
  let triggers: string[] = []
  const inputs = new Map<string, string>()
  if (on >= 0) {
    const inline = ls[on].text.replace(/^['"]?on['"]?:\s*/, '')
    if (inline) triggers = inline.replace(/[[\]]/g, '').split(',').map(s => s.trim()).filter(Boolean)
    else {
      const body = blockAfter(ls, on), lvl = body[0]?.indent ?? 0
      triggers = body.filter(l => l.indent === lvl).map(l => l.text.replace(/:.*$/, ''))
      const d = body.findIndex(l => l.indent === lvl && l.text.startsWith('workflow_dispatch'))
      const inp = d >= 0 ? body.findIndex((l, i) => i > d && l.text === 'inputs:') : -1
      if (inp >= 0) {
        const ib = blockAfter(body, inp), il = ib[0]?.indent ?? 0
        ib.forEach((l, i) => {
          if (l.indent !== il) return
          const desc = blockAfter(ib, i).find(x => x.text.startsWith('description:'))
          inputs.set(l.text.replace(/:.*$/, ''), desc ? unwrap(desc.text.replace(/^description:\s*/, '')) : '')
        })
      }
    }
  }
  const jobsAt = topKey('jobs'), jobs: Job[] = []
  const top = jobsAt < 0 ? ls : ls.slice(0, jobsAt)
  if (jobsAt >= 0) {
    const body = blockAfter(ls, jobsAt), lvl = body[0]?.indent ?? 2
    body.forEach((l, i) => {
      if (l.indent !== lvl) return
      const jl = blockAfter(body, i), key = (k: string) => jl.find(x => x.indent === lvl + 2 && x.text.startsWith(`${k}:`))
      const needsLine = key('needs')
      let needs: string[] = []
      if (needsLine) {
        const v = needsLine.text.replace(/^needs:\s*/, '')
        needs = (v ? v.replace(/[[\]]/g, '').split(',') : blockAfter(jl, jl.indexOf(needsLine)).map(x => x.text.replace(/^-\s*/, ''))).map(s => s.trim()).filter(Boolean)
      }
      jobs.push({ id: l.text.replace(/:.*$/, ''), if: unwrap(key('if')?.text.replace(/^if:\s*/, '') ?? ''), needs, lines: jl })
    })
  }
  return { triggers, inputs, top, jobs }
}

/** `expr`'s top-level `&&` parts (outside brackets and quotes). */
export function conjuncts(expr: string): string[] {
  const parts: string[] = []
  let depth = 0, q = '', cur = ''
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i]
    if (q) { if (c === q) q = ''; cur += c; continue }
    if (c === "'" || c === '"') q = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (depth === 0 && expr.startsWith('&&', i)) { parts.push(cur.trim()); cur = ''; i++; continue }
    cur += c
  }
  parts.push(cur.trim())
  return parts.filter(Boolean)
}

/** Whether a job runs only on workflow_dispatch: the workflow has no other trigger, its `if` requires it, or it needs
 *  such a job without `always()` / `!cancelled()` / `failure()` (which would run it anyway when that job is skipped). */
export function dispatchOnly(wf: Workflow, job: Job, seen = new Set<string>()): boolean {
  if (wf.triggers.every(t => t === 'workflow_dispatch')) return true
  if (conjuncts(job.if).some(c => /^github\.event_name\s*==\s*['"]workflow_dispatch['"]$/.test(c))) return true
  if (/\b(always|failure|cancelled)\(\)/.test(job.if) || seen.has(job.id)) return false
  seen.add(job.id)
  return job.needs.some(n => { const j = wf.jobs.find(x => x.id === n); return !!j && dispatchOnly(wf, j, seen) })
}
