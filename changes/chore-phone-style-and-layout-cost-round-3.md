visitor: none
engineering: Cold loads no longer restyle the whole page twice: `<html data-skin>` is gone (the `skin-<name>` class stays) and `data-motion` is written only when it changes what the CSS shows; `scripts/verify/root-restyle.ts` guards both (#794).
