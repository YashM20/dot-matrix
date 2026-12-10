/**
 * Ambient mode (#667), the first-load part: App mounts the gate once, and it loads the view (src/components/ambient,
 * lazy) while the address asks for it (./ambient-url.ts). Off its flag, nothing here does anything.
 */
import { lazy, Suspense, useSyncExternalStore } from 'react'
import { LoadBoundary } from '../components/LoadBoundary'
import { ambientCard, subscribeAmbient } from './ambient-url'

const Ambient = lazy(() => import('../components/ambient/Ambient').then(m => ({ default: m.Ambient })))

export function AmbientGate() {
  const card = useSyncExternalStore(subscribeAmbient, ambientCard, () => null)
  return card === null ? null : <LoadBoundary fallback={null}><Suspense fallback={null}><Ambient card={card} /></Suspense></LoadBoundary>
}
