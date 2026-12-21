visitor: none
engineering: The board tabs and DotName read their sizes in a ResizeObserver callback instead of a layout effect, so a board page's first React commit no longer forces the page's first layout or runs its passive effects in the same task; `scripts/verify/shell-layout.ts` keeps layout reads out of the shell's layout effects (#794).
