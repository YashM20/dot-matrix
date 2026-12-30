/**
 * Textures an IR pack builds on the GPU (#932): a pack whose GLSL prelude declares `uniform highp sampler2D <name>`
 * registers how to make it, and the WebGL2 renderer builds it once per context the first time an IR pass's source
 * names it (one fragment pass into an RGBA8 target, then mip-mapped), and binds it for that pass. The black-hole pack's
 * gas (`src/engine/astro/disc.ts`) is the only one; a pack's CPU side keeps its own table.
 */
export interface PackTexture {
  w: number
  h: number
  /** A complete GLSL ES 3.0 fragment shader writing `out vec4` for texel (floor(gl_FragCoord.x), floor(gl_FragCoord.y)). */
  fs: string
  /** Wrap along x (the azimuth): repeat; y always clamps. */
  repeatX?: boolean
}
export const PACK_TEXTURES: Record<string, PackTexture> = {}
/** The registered textures an IR pass's GLSL names, in a fixed order (their texture units follow it). */
export const packTexturesOf = (glsl: string): string[] => Object.keys(PACK_TEXTURES).filter(n => glsl.includes(`sampler2D ${n};`)).sort()
