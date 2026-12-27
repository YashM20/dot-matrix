/**
 * Bakes the planisphere's stars (#914) from the HYG database v4.0 by David Nash (astronexus), CC BY-SA 4.0
 * (https://github.com/astronexus/HYG-Database). The baked table is a derived work under the same licence, and the card
 * credits it. Run once by hand; the board never fetches it.
 *
 *   curl -sSLo hyg.csv.gz https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v40.csv.gz
 *   gzip -d hyg.csv.gz
 *   pnpm exec tsx scripts/world-stars.ts hyg.csv   → rewrites src/widgets/boards/world-stars-data.ts
 *
 * What it keeps: every star brighter than `MAG_CUT` (the primary of a multiple star only), plus each star a figure
 * line needs. Per star: right ascension and declination (J2000, as HYG gives them) and the visual magnitude, packed
 * into five characters (`./world-stars-data.ts` says how), and a label: the IAU proper name HYG carries, or the Bayer
 * letter and the constellation's abbreviation. The figures are this card's own stick figures of the best-known constellations, as
 * chains of Bayer letters.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { PACK } from '../src/widgets/boards/world-land'

const file = process.argv[2]
if (!file) { console.error('usage: pnpm exec tsx scripts/world-stars.ts <hygdata_v40.csv>'); process.exit(1) }
const OUT = 'src/widgets/boards/world-stars-data.ts'
const MAG_CUT = 3.1

/** One CSV line into fields (HYG quotes some strings; none hold a comma). */
const fields = (line: string) => line.split(',').map(s => s.replace(/^"|"$/g, ''))
const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean)
const head = fields(lines[0]), col = (k: string) => { const i = head.indexOf(k); if (i < 0) throw new Error(`no column ${k}`); return i }
const C = { ra: col('ra'), dec: col('dec'), mag: col('mag'), proper: col('proper'), bayer: col('bayer'), con: col('con'), comp: col('comp'), hip: col('hip'), flam: col('flam') }
interface Star { ra: number; dec: number; mag: number; proper: string; bayer: string; con: string; hip: string; flam: string }
const all: Star[] = lines.slice(2).map(fields).filter(r => r[C.comp] === '1' || r[C.comp] === '').map(r => ({
  ra: +r[C.ra], dec: +r[C.dec], mag: +r[C.mag], proper: r[C.proper], bayer: r[C.bayer], con: r[C.con], hip: r[C.hip], flam: r[C.flam],
}))

/** Figures: chains of `Bayer` (in the figure's constellation) or `Con.Bayer` (another one). A `-` breaks a chain. */
const FIGURES: Record<string, string> = {
  UMa: 'Eta Zet Eps Del Alp Bet Gam Del',
  UMi: 'Alp Del Eps Zet Bet Gam Eta Zet',
  Cas: 'Eps Del Gam Alp Bet',
  Cyg: 'Alp Gam Eta Bet - Del Gam Eps',
  Lyr: 'Alp Zet Del Gam Bet Zet',
  Aql: 'Gam Alp Bet',
  Ori: 'Lam Alp Zet Kap - Lam Gam Del Bet - Del Eps Zet - Alp Gam',
  Tau: 'Bet Eps Del Gam Alp Zet',
  Gem: 'Alp Bet - Alp Eps Mu. - Bet Del Gam',
  CMa: 'Bet Alp Del Eta - Del Eps',
  CMi: 'Alp Bet',
  Leo: 'Alp Eta Gam Zet Mu. Eps - Gam Del Bet The Alp',
  Boo: 'Alp Eps Del Bet Gam Rho Alp',
  Peg: 'Alp Bet And.Alp Gam Alp',
  And: 'Alp Del Bet Gam',
  Sco: 'Bet Del Pi. - Del Sig Alp Tau Eps Mu. Zet Eta The Iot Kap Lam',
  Sgr: 'Gam Del Eps Gam - Del Lam Phi Del - Phi Sig Tau Zet Phi - Zet Eps',
  Cru: 'Alp Gam - Bet Del',
  Cen: 'Alp Bet',
  Aur: 'Alp Bet The Tau.Bet Iot Alp',
  Crv: 'Gam Del Bet Eps Gam',
  Her: 'Eps Zet Eta Pi. Eps',
  Per: 'Del Alp Gam - Alp Bet',
}
const CON_NAMES: Record<string, string> = {
  And: 'ANDROMEDA', Aql: 'AQUILA', Ara: 'ARA', Ari: 'ARIES', Aur: 'AURIGA', Boo: 'BOOTES', CMa: 'CANIS MAJOR', CMi: 'CANIS MINOR',
  Cap: 'CAPRICORNUS', Car: 'CARINA', Cas: 'CASSIOPEIA', Cen: 'CENTAURUS', Cep: 'CEPHEUS', Cet: 'CETUS', Col: 'COLUMBA', CrB: 'CORONA BOREALIS',
  Cru: 'CRUX', Crv: 'CORVUS', Cyg: 'CYGNUS', Dra: 'DRACO', Eri: 'ERIDANUS', Gem: 'GEMINI', Gru: 'GRUS', Her: 'HERCULES', Hya: 'HYDRA',
  Hyi: 'HYDRUS', Lep: 'LEPUS', Leo: 'LEO', Lib: 'LIBRA', Lup: 'LUPUS', Lyr: 'LYRA', Mus: 'MUSCA', Oph: 'OPHIUCHUS', Ori: 'ORION', Pav: 'PAVO',
  Peg: 'PEGASUS', Per: 'PERSEUS', Phe: 'PHOENIX', PsA: 'PISCIS AUSTRINUS', Pup: 'PUPPIS', Sco: 'SCORPIUS', Ser: 'SERPENS', Sgr: 'SAGITTARIUS',
  Tau: 'TAURUS', TrA: 'TRIANGULUM AUSTRALE', Tri: 'TRIANGULUM', Tuc: 'TUCANA', UMa: 'URSA MAJOR', UMi: 'URSA MINOR', Vel: 'VELA', Vir: 'VIRGO',
  Aqr: 'AQUARIUS', Psc: 'PISCES', Cnc: 'CANCER', Cha: 'CHAMAELEON', Cir: 'CIRCINUS', Dor: 'DORADO', Ind: 'INDUS', Oct: 'OCTANS',
  Ret: 'RETICULUM', Sex: 'SEXTANS', Tel: 'TELESCOPIUM', Vol: 'VOLANS', Cae: 'CAELUM', CVn: 'CANES VENATICI', Cam: 'CAMELOPARDALIS',
  Del: 'DELPHINUS', Equ: 'EQUULEUS', Hor: 'HOROLOGIUM', Lac: 'LACERTA', LMi: 'LEO MINOR', Lyn: 'LYNX', Men: 'MENSA', Mic: 'MICROSCOPIUM',
  Mon: 'MONOCEROS', Nor: 'NORMA', Pic: 'PICTOR', Pyx: 'PYXIS', Scl: 'SCULPTOR', Sct: 'SCUTUM', Sge: 'SAGITTA', Vul: 'VULPECULA', For: 'FORNAX',
  Ant: 'ANTLIA', Aps: 'APUS', CrA: 'CORONA AUSTRALIS', Com: 'COMA BERENICES',
}
const GREEK: Record<string, string> = {
  Alp: 'ALPHA', Bet: 'BETA', Gam: 'GAMMA', Del: 'DELTA', Eps: 'EPSILON', Zet: 'ZETA', Eta: 'ETA', The: 'THETA', Iot: 'IOTA', Kap: 'KAPPA',
  Lam: 'LAMBDA', Mu: 'MU', Nu: 'NU', Xi: 'XI', Omi: 'OMICRON', Pi: 'PI', Rho: 'RHO', Sig: 'SIGMA', Tau: 'TAU', Ups: 'UPSILON', Phi: 'PHI',
  Chi: 'CHI', Psi: 'PSI', Ome: 'OMEGA',
}

/** The star a figure names: the brightest with that Bayer letter (Mu, Pi: `Mu.` matches `Mu`, `Mu1`, `Mu-1`). */
function find(con: string, b: string): Star {
  const want = b.replace(/\.$/, ''), hit = all.filter(s => s.con === con && (s.bayer === want || s.bayer.replace(/-?\d$/, '') === want)).sort((a, z) => a.mag - z.mag)[0]
  if (!hit) throw new Error(`no ${b} ${con}`)
  return hit
}
const keep = new Set<Star>(all.filter(s => s.mag <= MAG_CUT && s.proper !== 'Sol'))
const chains: Star[][] = []
for (const [con, text] of Object.entries(FIGURES)) for (const part of text.split(' - ')) {
  const chain = part.split(' ').map(tok => (tok.includes('.') && tok.length > 3 ? find(tok.split('.')[0], tok.split('.')[1]) : find(con, tok)))
  chain.forEach(s => keep.add(s))
  chains.push(chain)
}
// brightest first, so a star's index says its rank
const stars = [...keep].sort((a, z) => a.mag - z.mag)
const idx = new Map(stars.map((s, i) => [s, i]))

const ch = (n: number) => PACK[n]
const two = (n: number) => ch(n >> 6) + ch(n & 63)
const RA_Q = 4096, DEC_Q = 4096, MAG0 = -1.6, MAG_STEP = .1
let packed = ''
for (const s of stars) {
  const ra = Math.round((s.ra / 24) * RA_Q) % RA_Q, dec = Math.min(DEC_Q - 1, Math.round(((s.dec + 90) / 180) * (DEC_Q - 1))), mag = Math.max(0, Math.min(63, Math.round((s.mag - MAG0) / MAG_STEP)))
  packed += two(ra) + two(dec) + ch(mag)
}
/** The proper name, else the Bayer (or Flamsteed) designation with the IAU abbreviation: GAMMA VEL, as charts print it. */
const label = (s: Star) => (s.proper ? s.proper.toUpperCase() : `${s.bayer ? GREEK[s.bayer.replace(/-?\d$/, '')] ?? s.bayer.toUpperCase() : s.flam} ${s.con.toUpperCase()}`)
const names = stars.map(label).join('|')
const cons = stars.map(s => s.con)
const conList = [...new Set(cons)].sort()
const conOf = stars.map(s => ch(conList.indexOf(s.con))).join('')
const figure = chains.map(c => c.map(s => two(idx.get(s)!)).join('')).join(' ')
if (conList.length > 64 || stars.length > 4095) throw new Error('table too big for its packing')

const src = `/**
 * The planisphere's stars (#914), baked by \`scripts/world-stars.ts\` from the HYG database v4.0 (David Nash,
 * astronexus, https://github.com/astronexus/HYG-Database), CC BY-SA 4.0. This table is a derived work under the same
 * licence. Don't edit it by hand. Lazy: only the WORLD board's chunk imports it.
 *
 * \`STARS\`: five characters a star, brightest first, in the \`PACK\` alphabet (\`./world-land.ts\`): right ascension
 * (two characters, 0..4095 over 24 h), declination (two, 0..4095 over −90°..90°), visual magnitude (one, 0..63 in
 * steps of ${MAG_STEP} from ${MAG0}). \`NAMES\`: a label a star, \`|\` between them. \`CON\`: a character a star, its
 * constellation's place in \`CONS\`. \`FIGURES\`: the stick figures, a chain of star indices (two characters each) per
 * word.
 */
export const STAR_COUNT = ${stars.length}
export const RA_Q = ${RA_Q}, DEC_Q = ${DEC_Q}, MAG0 = ${MAG0}, MAG_STEP = ${MAG_STEP}
export const STARS = '${packed}'
export const NAMES = '${names.replace(/'/g, "\\'")}'
export const CONS = '${conList.map(c => CON_NAMES[c] ?? c.toUpperCase()).join('|')}'
export const CON = '${conOf}'
export const FIGURES = '${figure}'
`
writeFileSync(OUT, src)
console.log(`${OUT}: ${stars.length} stars (mag ≤ ${MAG_CUT} and ${stars.filter(s => s.mag > MAG_CUT).length} figure stars), ${chains.length} chains, ${conList.length} constellations, ${src.length} bytes`)
