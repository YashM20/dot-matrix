visitor: Blog posts show their top picture sooner on phones, and the privacy and terms pages no longer shift while they load.
engineering: The built posts carry the bar, the post line and the hero (a palette PNG under 12 kB, as a data URI) in their HTML, and the legal pages use Oxanium with `font-display: optional` and a preload, so their text never reflows (#779).
