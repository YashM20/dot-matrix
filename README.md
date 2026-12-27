# Moodboard assets

Saved pictures, loops and scripts for the moodboard page. The plan is in the issue with this branch's number.

| Folder | What is in it |
|---|---|
| `whale/` | an 8 s loop (1920 x 1080), the split picture, and the same moment with and without dither (3200 x 1800) |
| `temple/` | the same set for the flooded temple |
| `fonts/` | four pictures of the site's dot fonts (3200 x 1800) |
| `scripts/moodboard/` | the scripts that draw all of it |

To run a script, copy `scripts/moodboard/` into a checkout of `main` and run it from the repo root. The scripts that make video or the whale pictures need ffmpeg: put it on the PATH, or set `FFMPEG` to its full path.

- `whale.ts`: `render <dir> 0 96 1` draws the frames, then `still <dir> 0 <out.png>`, `full <dir> 72 <out.png> flat|dither` or `video <dir> <out.mp4>`. Split `render` over a few processes with its last number (the step): it takes 2 to 3 s a frame.
- `temple/render.ts` (split picture), `temple/pair.ts` (with and without dither), `temple/make-video.ts` (loop).
- `type-specimen.ts`, `type-variants.ts` write the font sheets as HTML, and `html-shot.ts` turns them into PNG.
