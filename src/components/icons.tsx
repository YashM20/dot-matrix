/**
 * The chrome's icons, one module (DESIGN.md › Chrome components): the toolbar (PillBar.tsx: the widget page, NEXT
 * BOARD), the card row (CardRow.tsx) and the board picker. Inline SVG at 16 px with a 1.5 stroke in `currentColor`,
 * class `icon` (src/site/controls.css). Each icon is its own export, so a chunk carries only the paths it uses.
 * Small actions take an icon, never an arrow character or a bare word; the icon stays muted with its control.
 * An icon that stands in for a small glyph (a caret, a lock, a link arrow) sits in a `.glyph-mark` span: the size of
 * the text around it, with a 1 px stroke (controls.css).
 * Paths from Lucide (https://lucide.dev), ISC License, Copyright (c) Lucide Contributors.
 */
import type { ReactNode } from 'react'

const Svg = ({ children, fill = 'none' }: { children: ReactNode; fill?: string }) => <svg className="icon" viewBox="0 0 24 24" width="16" height="16" fill={fill}
  stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>

/** lucide: arrow-up-right (open a card's page) */
export const OpenIcon = () => <Svg><path d="M7 7h10v10" /><path d="M7 17 17 7" /></Svg>
/** lucide: link */
export const LinkIcon = () => <Svg><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></Svg>
/** lucide: check (LINK's icon for a moment after a copy) */
export const CopiedIcon = () => <Svg><path d="M20 6 9 17l-5-5" /></Svg>
/** lucide: ellipsis (MORE) */
export const MoreIcon = () => <Svg><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /><circle cx="5" cy="12" r="1" /></Svg>
/** lucide: pencil (REMIX) */
export const RemixIcon = () => <Svg><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" /></Svg>
/** lucide: share (SHARE: the system share sheet) */
export const ShareIcon = () => <Svg><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><path d="m16 6-4-4-4 4" /><path d="M12 2v13" /></Svg>
/** lucide: play */
export const PlayIcon = () => <Svg><path d="M6 3v18l14-9z" /></Svg>
/** lucide: scan-eye (X-RAY) */
export const XrayIcon = () => <Svg><path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><circle cx="12" cy="12" r="1" /><path d="M18.944 12.33a1 1 0 0 0 0-.66 7.5 7.5 0 0 0-13.888 0 1 1 0 0 0 0 .66 7.5 7.5 0 0 0 13.888 0" /></Svg>
/** lucide: chevron-left (back to a board) */
export const BackIcon = () => <Svg><path d="m15 18-6-6 6-6" /></Svg>
/** lucide: arrow-left (previous card) */
export const PrevIcon = () => <Svg><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></Svg>
/** lucide: arrow-right (next card, next board) */
export const NextIcon = () => <Svg><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></Svg>
/** lucide: chevron-down (the site bar's contents menu) */
export const ChevronDownIcon = () => <Svg><path d="m6 9 6 6 6-6" /></Svg>
/** lucide: x (close a sheet or a menu) */
export const CloseIcon = () => <Svg><path d="M18 6 6 18" /><path d="m6 6 12 12" /></Svg>

/** lucide: contrast (the site bar's THEME popover, src/site/bar/ThemeShell.tsx) */
export const ThemeIcon = () => <Svg><circle cx="12" cy="12" r="10" /><path d="M12 18a6 6 0 0 0 0-12v12z" /></Svg>
/** lucide: chevron-right (a closed twist, one frame forward) */
export const ChevronRightIcon = () => <Svg><path d="m9 18 6-6-6-6" /></Svg>
const DotSvg = ({ children }: { children: ReactNode }) => <svg className="icon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false">{children}</svg>

/** dotted command menu (top bar and dock: input bar over two menu rows, 5x5 dot grid matching mark.svg, #683) */
export const CommandMenuIcon = () => <DotSvg>
  <circle cx="2" cy="2" r="1" /><circle cx="5" cy="2" r="1" /><circle cx="8" cy="2" r="1" /><circle cx="11" cy="2" r="1" /><circle cx="14" cy="2" r="1" />
  <circle cx="2" cy="8" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="11" cy="8" r="1" /><circle cx="14" cy="8" r="1" />
  <circle cx="2" cy="14" r="1" /><circle cx="8" cy="14" r="1" /><circle cx="11" cy="14" r="1" />
</DotSvg>
/** dotted keyboard (dock keyboard and command help sheet: two key rows over modifiers and spacebar, #683) */
export const KeyboardHelpIcon = () => <DotSvg>
  <circle cx="2" cy="4" r="1" /><circle cx="5" cy="4" r="1" /><circle cx="8" cy="4" r="1" /><circle cx="11" cy="4" r="1" /><circle cx="14" cy="4" r="1" />
  <circle cx="2" cy="8" r="1" /><circle cx="5" cy="8" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="11" cy="8" r="1" /><circle cx="14" cy="8" r="1" />
  <circle cx="2" cy="12" r="1" /><circle cx="6" cy="12" r=".95" /><circle cx="8" cy="12" r=".95" /><circle cx="10" cy="12" r=".95" /><circle cx="14" cy="12" r="1" />
</DotSvg>
/** lucide: heart (LIKE; filled with currentColor once liked, so it takes the control's colour and never an emoji red) */
export const HeartIcon = ({ filled = false }: { filled?: boolean }) => <Svg fill={filled ? 'currentColor' : 'none'}><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" /></Svg>
/** lucide: lock (the editor's locked layer or frame) */
export const LockIcon = () => <Svg><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></Svg>
/** lucide: lock-open */
export const UnlockIcon = () => <Svg><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 9.9-1" /></Svg>
/** lucide: grip-vertical (drag a layer row) */
export const GripIcon = () => <Svg><circle cx="9" cy="12" r="1" /><circle cx="9" cy="5" r="1" /><circle cx="9" cy="19" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="15" cy="5" r="1" /><circle cx="15" cy="19" r="1" /></Svg>
/** lucide: eye (a shown layer or frame) */
export const EyeIcon = () => <Svg><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" /></Svg>
/** lucide: eye-off (a hidden one) */
export const EyeOffIcon = () => <Svg><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" /><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" /><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" /><path d="m2 2 20 20" /></Svg>
/** lucide: minus (zoom out, a stepper's step down) */
export const MinusIcon = () => <Svg><path d="M5 12h14" /></Svg>
/** lucide: plus (zoom in, a stepper's step up) */
export const PlusIcon = () => <Svg><path d="M5 12h14" /><path d="M12 5v14" /></Svg>
/** lucide: arrow-up (bring forward, up to the frame) */
export const UpIcon = () => <Svg><path d="m5 12 7-7 7 7" /><path d="M12 19V5" /></Svg>
/** lucide: arrow-down (send backward) */
export const DownIcon = () => <Svg><path d="M12 5v14" /><path d="m19 12-7 7-7-7" /></Svg>
/** lucide: align-horizontal-distribute-center (distribute horizontally) */
export const DistributeXIcon = () => <Svg><rect width="6" height="14" x="4" y="5" rx="2" /><rect width="6" height="10" x="14" y="7" rx="2" /><path d="M17 22v-5" /><path d="M17 7V2" /><path d="M7 22v-3" /><path d="M7 5V2" /></Svg>
/** lucide: align-vertical-distribute-center (distribute vertically) */
export const DistributeYIcon = () => <Svg><path d="M22 17h-3" /><path d="M22 7h-5" /><path d="M5 17H2" /><path d="M7 7H2" /><rect x="5" y="14" width="14" height="6" rx="2" /><rect x="7" y="4" width="10" height="6" rx="2" /></Svg>
