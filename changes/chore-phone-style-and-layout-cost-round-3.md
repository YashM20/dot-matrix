visitor: Pages do less style work while they load, on phones and desktops.
engineering: Cold loads no longer restyle the whole page for `<html data-skin>` (gone; the `skin-<name>` class stays) or `<html data-motion="full">` (now written only when it changes what the CSS shows); `scripts/verify/root-restyle.ts` guards both (#794, #908).
