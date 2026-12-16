# Blog

The posts at `/blog/` on the site. Every long piece is a post, in one layout: the essay's measure, type, theme and figures. The list, its order, the deks and the thumbnails live in `src/blog/posts.ts`. The page code is `src/blog/`.

## Posts

The order is deliberate: the essay first, because it tours the whole engine, then the tutorials in reading order, then the guides (`guide: true` in `posts.ts`), which the index lists under GUIDES (`/blog/#guides`, linked from ABOUT and the palette).

| Post | URL | Source | Reader |
|---|---|---|---|
| Ditherpunk for UI | `/blog/dot-matrix-essay/` | `src/essay/Essay.tsx` (a TSX page with its own live figures) | anyone |
| Build your own dot engine | `/blog/build-your-own-dot-engine/` | [`build-your-own-dot-engine.md`](build-your-own-dot-engine.md) | front-end developers |
| A tiny language for dots | `/blog/a-tiny-language-for-dots/` | [`a-tiny-language-for-dots.md`](a-tiny-language-for-dots.md) | tool makers and creative coders |
| Living matter | `/blog/living-matter/` | [`living-matter.md`](living-matter.md) | generative artists |
| Make your first card (guide) | `/blog/make-your-first-card/` | [`make-your-first-card.md`](make-your-first-card.md) | visitors using MAKE; listed only while the `make` flag is on |
| Matrix cards for shadcn (guide) | `/blog/shadcn-registry/` | [`shadcn-registry.md`](shadcn-registry.md) | React developers installing cards from the `@matrix` registry |
| Matrix in your AI app (guide) | `/blog/mcp-server/` | [`mcp-server.md`](mcp-server.md) | anyone adding the hosted MCP server to Claude, ChatGPT, Cursor, VS Code and other apps |
| Field IR cookbook (guide) | `/blog/field-ir-cookbook/` | [`field-ir-cookbook.md`](field-ir-cookbook.md) | visitors writing dot programs |
| Behind the boards (guide) | `/blog/behind-the-boards/` | [`behind-the-boards.md`](behind-the-boards.md) | visitors curious about the pond, squares and workshop |
| How the live cards get their data (guide) | `/blog/live-data/` | [`live-data.md`](live-data.md) | visitors curious where the LIVE and WORLD cards get their numbers |
| Faster CI on free runners | `/blog/faster-ci/` | [`faster-ci.md`](faster-ci.md) | anyone with a slow CI |
| Card pages in under a second | `/blog/card-pages-in-under-a-second/` | [`card-pages-in-under-a-second.md`](card-pages-in-under-a-second.md) | front-end developers chasing LCP |

The essay's old addresses (`/essay`, `/essay/`, `/essay.html`, `?tab=essay`) redirect to its post.

## Writing a markdown post

1. Add `docs/blog/<slug>.md` and a row in `src/blog/posts.ts` (slug, title, dek, reader, thumbnail card, date).
2. Plan each section's visual first (`docs/WRITING.md`). Write it as a note: `<!-- VISUAL: kind=card · what=<card id> · notice=<what to look at> -->`. A `card` note shows that live card, and its board must be in `src/blog/cards.ts`. A `diagram` or `interactive` note whose `what` is in `src/blog/figures.tsx` shows that figure: `quantize` (the essay's quantize and roundness sliders), `ir` (the essay's Field IR editor) or `program` (the same editor running the code block right after the note). Any other note stays hidden until its figure is drawn (`?drafts` shows a placeholder). Write `steps` as a numbered list under the note.
3. The renderer (`src/blog/markdown.ts`) reads headings, paragraphs, lists, tables (GFM rule row: `---:` sets a column right, `:---:` centres it, and its cell count must match the header's), fenced code (shown with COPY), links, bold, italics, inline code and `$…$` maths. Links to another post's `.md` file open that post. It runs at build time: the page gets each post already parsed, with its code coloured (`src/blog/prepare.ts`, `scripts/verify/blog-prepared.ts`).
4. Run `npx tsx scripts/site/prose-lint.ts docs/blog/<slug>.md`: 0 errors. `npx tsx scripts/verify/blog-posts.ts` checks that every card and program figure loads.
5. A post about a feature behind a release flag gets `flag` in `posts.ts`: it stays out of the index, the palette, the sitemap and the built pages while the flag is off. A draft gets `flag: 'draftposts'` until the owner has read it, and its slug joins the `/blog.html` rewrite in `vercel.json` (`seo-check.ts` checks both lists match). To publish it, drop the flag, set its date and take its slug out of that rewrite.

## Images

Each post can have two images in `public/og/blog/`, named by slug (`blog` is the index):
- `<slug>-hero.png`, 1600×640: the top of the post. The alt text is in `alt.json`, keyed by slug. The build puts the file into the post's HTML as a data URI (`scripts/site/post-top-html.ts`), so it has to stay under 12 kB: `scripts/og-blog.ts` writes it with a palette.
- `<slug>-social.png`, 1200×630: `og:image` and `twitter:image`.

Until a file exists, the post shows its live card and shares `/og/default.png`. The build picks the files up on its own.
