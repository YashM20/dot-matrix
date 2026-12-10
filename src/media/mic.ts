/**
 * Microphone onsets for a card (#22, app-level, browser only): `getUserMedia` audio → an `AnalyserNode` → the RMS
 * level of each read → `createOnset` (`src/audio/onset.ts`). Input only: nothing is played, the analyser feeds a
 * gain of 0 (so every browser keeps pulling it), and no sample leaves the page.
 *
 * Nothing is requested and no `AudioContext` exists until `start()`, which the card's MIC control triggers. The
 * frame the card reads (`ctx.media.onset`) is 4 floats: [strength of the last onset, level dBFS, onset count, 1].
 * Its own chunk, loaded by `useMic` only when a card with a mic control mounts.
 */
import type { Raster } from '../engine/raster'
import { ONSET, createOnset, levelDb } from '../audio/onset'
import type { CameraStatus } from './camera'

export interface MicCapture {
  readonly status: CameraStatus
  /** The onset frame; the same object for the capture's lifetime. */
  readonly raster: Raster
  start(): Promise<void>
  stop(): void
  /** Read the newest audio into the frame. False when not live. */
  read(): boolean
}

export function createMic(opts: { onStatus?: (s: CameraStatus) => void } = {}): MicCapture {
  const raster: Raster = { grid: { cols: 4, rows: 1 }, space: 'card', data: new Float32Array([0, -100, 0, 1]) }
  const onset = createOnset()
  let status: CameraStatus = 'idle', token = 0
  let g: { ac: AudioContext; stream: MediaStream; an: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null = null
  const set = (s: CameraStatus) => { status = s; opts.onStatus?.(s) }
  const close = () => {
    if (!g) return
    g.stream.getTracks().forEach(t => t.stop())
    void g.ac.close().catch(() => undefined)
    g = null
  }
  return {
    raster,
    get status() { return status },
    async start() {
      if (status === 'live' || status === 'starting') return
      const mine = ++token
      set('starting')
      let ac: AudioContext | null = null
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') throw Object.assign(new Error('no microphone API'), { name: 'NotSupportedError' })
        // made on the tap that turned MIC on, so it starts running
        ac = new AudioContext()
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false })
        if (mine !== token) { stream.getTracks().forEach(t => t.stop()); void ac.close(); return }
        const an = ac.createAnalyser(), sink = ac.createGain()
        an.fftSize = 2048; sink.gain.value = 0
        ac.createMediaStreamSource(stream).connect(an)
        an.connect(sink).connect(ac.destination)
        if (ac.state === 'suspended') await ac.resume().catch(() => undefined)
        g = { ac, stream, an, buf: new Float32Array(an.fftSize) }
        onset.reset(); raster.data.set([0, -100, 0, 1])
        set('live')
      } catch (error) {
        if (ac && !g) void ac.close().catch(() => undefined)
        if (mine !== token) return
        const name = (error as DOMException)?.name
        set(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error')
      }
    },
    stop() {
      token++
      close()
      if (status !== 'denied' && status !== 'error') set('idle')
    },
    read() {
      if (!g || status !== 'live') return false
      if (g.stream.getTracks().every(t => t.readyState === 'ended')) {
        close(); status = 'error'; queueMicrotask(() => { if (status === 'error') opts.onStatus?.('error') })
        return false
      }
      g.an.getFloatTimeDomainData(g.buf)
      const db = levelDb(g.buf), k = onset.push(db, g.ac.currentTime), d = raster.data
      d[ONSET.level] = db
      if (k > 0) { d[ONSET.strength] = k; d[ONSET.count]++ }
      return true
    },
  }
}
