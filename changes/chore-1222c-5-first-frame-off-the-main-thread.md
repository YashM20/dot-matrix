visitor: none
engineering: Behind the new `builtframe` release flag, off by default, the build writes a live card's first frame (t = 0) into its card page and the page draws those dots instead of sampling them; the other option, the sample worker drawing that frame, measured slower and is not kept (#794).
