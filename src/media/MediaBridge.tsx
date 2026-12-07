/**
 * A camera or HAND card's media (#539): the camera and hand-mode hooks, mounted by `DotWidget` only for a card that
 * declares `media: 'camera'` or has a `hand` control, from a lazy chunk, so first load carries neither hook. Renders
 * nothing; reports the feed to its card whenever it changes, and `null` when it unmounts.
 */
import { useLayoutEffect } from 'react'
import type { ControlPatch, GridConfig } from '../engine'
import type { CameraStatus } from './camera'
import { useCamera, type CameraFeed } from './useCamera'
import { useHandMode } from './useHand'

export interface MediaState {
  status: CameraStatus
  /** The camera's data (`camState`, tilt); empty on a card without a camera. */
  cam: Record<string, number>
  /** HAND mode's data (`hand`, `handState`, `handSeen`); empty on a card without a `hand` control. */
  hand: Record<string, number>
  /** The frame's `ctx.media` (a camera card only). */
  read?: CameraFeed['read']
  /** Routes `hand` edits to the page-wide HAND mode. */
  intercept: (patch: ControlPatch) => ControlPatch
}
export interface MediaBridgeProps { camera: boolean; hand: boolean; on: boolean; grid: GridConfig | undefined; onMedia: (m: MediaState | null) => void }

const NONE: Record<string, number> = {}

export function MediaBridge({ camera: withCamera, hand: withHand, on, grid, onMedia }: MediaBridgeProps) {
  const hand = useHandMode(withHand), camera = useCamera(withCamera, on, grid)
  useLayoutEffect(() => {
    onMedia({ status: camera.status, cam: withCamera ? camera.data : NONE, hand: hand.data, read: withCamera ? camera.read : undefined, intercept: hand.intercept })
  }, [camera.status, camera.data, camera.read, hand.data, hand.intercept, withCamera, onMedia])
  useLayoutEffect(() => () => onMedia(null), [onMedia])
  return null
}
