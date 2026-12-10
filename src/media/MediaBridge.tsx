/**
 * A camera or HAND card's media (#539): the camera and hand-mode hooks, mounted by `DotWidget` only for a card that
 * declares `media: 'camera'` or has a `hand` control, from a lazy chunk, so first load carries neither hook. A camera
 * card with a `mic` control also gets microphone onsets (#22, `ctx.media.onset`). Renders nothing; reports the feed
 * to its card whenever it changes, and `null` when it unmounts.
 */
import { useCallback, useLayoutEffect, useMemo } from 'react'
import type { ControlPatch, GridConfig } from '../engine'
import type { Raster } from '../engine/raster'
import type { CameraStatus } from './camera'
import { useCamera, type CameraFeed } from './useCamera'
import { useHandMode } from './useHand'
import { useMic } from './useMic'

export interface MediaState {
  status: CameraStatus
  /** The camera's data (`camState`, tilt) and the mic's (`micState`); empty on a card without a camera. */
  cam: Record<string, number>
  /** HAND mode's data (`hand`, `handState`, `handSeen`); empty on a card without a `hand` control. */
  hand: Record<string, number>
  /** The frame's `ctx.media` (a camera card only). */
  read?: CameraFeed['read']
  /** Routes `hand` edits to the page-wide HAND mode. */
  intercept: (patch: ControlPatch) => ControlPatch
}
export interface MediaBridgeProps {
  camera: boolean; hand: boolean; on: boolean; grid: GridConfig | undefined; onMedia: (m: MediaState | null) => void
  /** Microphone onsets (a camera card with a `mic` control), started only once `micOn`. */
  mic?: boolean; micOn?: boolean
}

const NONE: Record<string, number> = {}

export function MediaBridge({ camera: withCamera, hand: withHand, on, grid, onMedia, mic: withMic = false, micOn = false }: MediaBridgeProps) {
  const hand = useHandMode(withHand), camera = useCamera(withCamera, on, grid), mic = useMic(withCamera && withMic, micOn)
  const camRead = camera.read, micRead = mic.read
  const both = useCallback(() => {
    const m = camRead(), o = micRead()
    if (!o) return m
    // the camera's media on the prototype: its lazy getters (silhouette, motion) stay lazy
    const out: Record<string, Raster | undefined> = Object.create(m ?? null)
    out.onset = o
    return out
  }, [camRead, micRead])
  const cam = useMemo(() => (withCamera ? (withMic ? { ...camera.data, ...mic.data } : camera.data) : NONE), [withCamera, withMic, camera.data, mic.data])
  useLayoutEffect(() => {
    onMedia({ status: camera.status, cam, hand: hand.data, read: withCamera ? (withMic ? both : camRead) : undefined, intercept: hand.intercept })
  }, [camera.status, cam, camRead, both, hand.data, hand.intercept, withCamera, withMic, onMedia])
  useLayoutEffect(() => () => onMedia(null), [onMedia])
  return null
}
