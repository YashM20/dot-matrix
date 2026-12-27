// The temple as two full pictures: one with no dither, one all dithered. Same frame, same five tones.
import { bitmapFont } from '../../../src/engine/fields/bitmapFont'
import { blueNoise } from '../../../src/engine/halftone/mask'
import { writePngRgb } from './png'
import { quantizeSanctuaryFrame, rasterizeDotMatrix } from './render'
import { renderSanctuary } from './scene'

const W = 400, H = 225, P = 8, bn = blueNoise(), buf = renderSanctuary(W, H, 0)
for (const [file, title, split] of [['before', 'NO DITHER', W], ['after', 'DITHER', 0]] as const) {
  const { levels, redMask } = quantizeSanctuaryFrame(buf, split, bn, false)
  // the label sits top centre, so a side-by-side crop keeps it; drawn two dots per font pixel
  const S = 2, w = (title.length * 6 - 1) * S, x0 = Math.round((W - w) / 2), y0 = 5
  for (let y = 0; y < y0 + 7 * S + 4; y++) for (let x = x0 - 6; x < x0 + w + 6; x++) { levels[y * W + x] = 0; redMask[y * W + x] = 0 }
  ;[...title].forEach((ch, i) => bitmapFont[ch]?.forEach((row, ry) => row.forEach((on, rx) => {
    if (on) for (let a = 0; a < S * S; a++) levels[(y0 + ry * S + (a >> 1)) * W + x0 + (i * 6 + rx) * S + (a & 1)] = 4
  })))
  writePngRgb(`scripts/moodboard/temple/${file}.png`, W * P, H * P, rasterizeDotMatrix(W, H, P, levels, redMask, -1))
}
