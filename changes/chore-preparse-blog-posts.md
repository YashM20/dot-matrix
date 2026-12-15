visitor: Blog posts open faster, since their text and code colours now arrive ready to show.
engineering: Markdown posts are parsed and their code blocks coloured at build time (blogPosts plugin in vite.config.ts, src/blog/prepare.ts), so Doc.tsx no longer runs parse() or highlight() when a post opens; blog-prepared checks the built blocks equal the runtime parse for every post (#751).
