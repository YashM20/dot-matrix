/**
 * MAKE's way in, a chunk of its own (#785). The editor imports every board, so whoever `import()`s it carries the list of
 * some 90 files it preloads. Here that list loads when MAKE opens, instead of with every page of the site.
 */
const editor = import('./Editor')
/** The editor, fetched since this module ran. */
export const loadEditor = () => editor
