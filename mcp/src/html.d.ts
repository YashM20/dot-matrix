// esbuild's text loader turns `import html from '../dist/heartbeat.html'` into the file's contents (`./http-entry.ts`).
declare module '*.html' {
  const text: string
  export default text
}
