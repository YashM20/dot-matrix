/**
 * Held keys for a game card on its own page (`WidgetPreset.keys`): code → data key, 1 while down. Ignored while
 * typing, inside the palette, or (Space / Enter) on a focused button or link, so the page's own keys still work.
 * Everything lets go when the window loses focus.
 */
import { useEffect, useState } from 'react'

const editable = (el: HTMLElement | null) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

export function useHeldKeys(keys: Record<string, string> | undefined): Record<string, number> | undefined {
  const [held, setHeld] = useState<Record<string, number>>()
  useEffect(() => {
    if (!keys) return
    const down = new Set<string>()
    const publish = () => {
      const d: Record<string, number> = {}
      for (const k of Object.values(keys)) d[k] = 0
      for (const code of down) d[keys[code]] = 1
      setHeld(d)
    }
    const onDown = (e: KeyboardEvent) => {
      if (!Object.hasOwn(keys, e.code) || e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (editable(el) || document.querySelector('.pal-backdrop, .pal-shell')) return
      if (e.code === 'Space' && el?.closest('button, a, [role="button"]') && !el.closest('.dot-card')) return
      e.preventDefault()
      if (down.has(e.code)) return
      down.add(e.code); publish()
    }
    const onUp = (e: KeyboardEvent) => { if (down.delete(e.code)) publish() }
    const clear = () => { if (down.size) { down.clear(); publish() } }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', clear)
    }
  }, [keys])
  return keys ? held : undefined
}
