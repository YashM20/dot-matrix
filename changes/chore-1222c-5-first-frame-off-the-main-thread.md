visitor: none
engineering: Behind the new `builtframe` release flag, off by default, the build writes a live card's first frame (t = 0) into its card page and the page draws those dots instead of sampling them; the page refuses the frame when the card's layer text differs (a saved best score), and cards fed by a card page's live source get none (#794, #893).
