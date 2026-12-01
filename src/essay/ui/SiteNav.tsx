/** The footer shared by the blog and the lab (their own pages, outside the app shell); the bar on top is
 * src/site/bar/SiteBar.tsx. */
export const SiteFoot = ({ name }: { name: string }) => (
  <footer className="essay-foot"><span>MATRIX · {name}</span><span>FIELD → GRID SAMPLER → RENDERER</span><span><a href="/privacy">PRIVACY</a> · <a href="/terms">TERMS</a></span></footer>
)
