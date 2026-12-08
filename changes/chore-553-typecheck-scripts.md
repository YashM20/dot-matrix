visitor: none
engineering: The root typecheck now covers `scripts/` through a new `tsconfig.scripts.json`; 48 type errors are fixed and the 43 still open (on 34 lines in 22 files) carry a line-level `@ts-expect-error (#553)`, which fails once its error is fixed. `pnpm build`, which Vercel runs, typechecks only the app, `vite.config.ts` and `api/`, so a script's type error can't block a deploy.
