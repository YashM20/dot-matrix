visitor: none
engineering: The render-blocking sheet takes Tailwind's preflight only (no unused utilities, theme layer or @property rules), the CONTRAST: MORE theme rules drop their universal `[data-contrast="more"] *` form, and first-load rules that ended in a `:where()` or equal-weight `:is()` list are split so browsers can file them; scripts/verify/first-load-css.ts pins it (#794).
