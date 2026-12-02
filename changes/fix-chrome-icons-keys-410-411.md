visitor: Carets, the like heart, close buttons and the editor's layer controls are now drawn as icons, and keyboard hints show ⌘ on a Mac and Ctrl everywhere else.
engineering: icons.tsx replaces the chrome's Unicode glyphs in a `.glyph-mark` span, and src/site/keys.ts gives keyboard hints the platform's modifier and screen-reader words, with Node checks in scripts/verify/ (#410, #411, #478).
