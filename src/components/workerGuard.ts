/**
 * Guards worker frame replies against overtaking a newer local draw without breaking when the clock seeks
 * backwards (X-ray `sharedClock().seek()`, #811). Every worker request carries a monotonic sequence number;
 * a local draw raises the floor above every request already sent so late in-flight replies are dropped,
 * while any fresh request sent afterwards (including at an earlier clock time `t`) is accepted.
 */
export interface ReplyGuard {
  /** Record that a worker request with monotonic `seq` at clock time `t` was sent or queued. */
  requested(seq: number, t: number): void
  /** Record that the card drew locally on the main thread, invalidating all earlier worker requests. */
  drewLocal(): void
  /** True when a worker reply with `seq` is allowed to paint. */
  accept(seq: number): boolean
}

export function createReplyGuard(): ReplyGuard {
  let lastReq = 0, lastT = -Infinity, minSeq = 0
  return {
    requested(seq, t) {
      if (seq <= 0) return
      if (t < lastT) minSeq = Math.max(minSeq, seq)
      if (seq > lastReq) lastReq = seq
      lastT = t
    },
    drewLocal() { minSeq = lastReq + 1 },
    accept(seq) { return seq >= minSeq },
  }
}
