visitor: none
engineering: DESK's calculator, label maker and typewriter build their key caps, outlines and rasters on their first frame (`once` in desk-kit), so loading /desk/ no longer builds them on the main thread while the worker draws them; the desk chunk's import does about a third of the work (#794).
