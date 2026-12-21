/**
 * The WebGL2 renderer's compiled programs (#794). Compiling and linking only queue work on the GPU side; what waits is
 * the first status query (`LINK_STATUS`), which holds the main thread until the GPU has finished the compile. A card's
 * first GPU frame used to ask at once, so the compile of its programs landed in one long task with the context's setup.
 *
 * `poll` starts a program's compile and never waits on it in the task that started it. With
 * KHR_parallel_shader_compile it asks `COMPLETION_STATUS_KHR`, which does not wait, and reports "still compiling" until
 * the GPU is done. Without the extension it asks `LINK_STATUS` from the next task on: by then the GPU has usually done
 * the compile, so the wait is short. `get` is the old path (compile and wait), for callers that must draw now.
 */

export interface Prog { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }
interface Entry extends Prog {
  /** The shaders until the link is checked (then deleted); null once checked. */
  shaders: [WebGLShader, WebGLShader] | null
  /** The task it started in (`Programs.turn`): its status is not asked in that task. */
  turn: number
}
/** A program's sources, made only when its compile starts (an IR program builds its fragment shader). */
export type Sources = () => [vs: string, fs: string]

type ParallelExt = { COMPLETION_STATUS_KHR: number }

export class Programs {
  private map = new Map<string, Entry | null>()
  private gl: WebGL2RenderingContext
  private onFail: (key: string, log: string) => void
  private parallel: ParallelExt | null
  /** Bumped by a timer after a compile starts: a program started in an earlier task has a smaller `turn`. */
  private turn = 0
  private bumping = false

  constructor(gl: WebGL2RenderingContext, onFail: (key: string, log: string) => void) {
    this.gl = gl; this.onFail = onFail
    this.parallel = gl.getExtension('KHR_parallel_shader_compile') as ParallelExt | null
  }

  /** True when the context offers KHR_parallel_shader_compile (status asked without waiting). */
  get nonBlocking(): boolean { return !!this.parallel }

  clear() { this.map.clear() }

  /** The program, compiled and linked now (waits for the GPU if it has to); null if it failed. */
  get(key: string, src: Sources): Prog | null {
    const have = this.map.get(key)
    if (have === null) return null
    return this.check(key, have ?? this.start(key, src))
  }

  /**
   * Is the program ready, without waiting on its compile? Starts it if not started. True: linked; false: still
   * compiling (or started in this task); null: it failed (the frame cannot draw on the GPU).
   */
  poll(key: string, src: Sources): boolean | null {
    const have = this.map.get(key)
    if (have === null) return null
    if (have && !have.shaders) return true
    const e = have ?? this.start(key, src)
    if (e.turn === this.turn) return false
    if (this.parallel && !this.gl.getProgramParameter(e.p, this.parallel.COMPLETION_STATUS_KHR)) return false
    return this.check(key, e) !== null
  }

  private start(key: string, src: Sources): Entry {
    const gl = this.gl, [vs, fs] = src()
    const sh = (type: number, s: string) => { const x = gl.createShader(type)!; gl.shaderSource(x, s); gl.compileShader(x); return x }
    const v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs), p = gl.createProgram()!
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p)
    const e: Entry = { p, u: new Map(), shaders: [v, f], turn: this.turn }
    this.map.set(key, e)
    if (!this.bumping) { this.bumping = true; setTimeout(() => { this.turn++; this.bumping = false }, 0) }
    return e
  }

  /** Ask the link status (this is the call that waits for the GPU), log a failure and free the shaders. */
  private check(key: string, e: Entry): Prog | null {
    if (!e.shaders) return e
    const gl = this.gl, [v, f] = e.shaders
    let out: Entry | null = e
    if (!gl.getProgramParameter(e.p, gl.LINK_STATUS) && !gl.isContextLost()) {
      this.onFail(key, [gl.getShaderInfoLog(v), gl.getShaderInfoLog(f), gl.getProgramInfoLog(e.p)].filter(Boolean).join('\n'))
      out = null
    }
    gl.deleteShader(v); gl.deleteShader(f)
    e.shaders = null
    this.map.set(key, out)
    return out
  }
}
