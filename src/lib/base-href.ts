// Record the page's absolute base URL in stashed HTML so relative CSS/images resolve when
// rendered later. Replace any existing <base>, because a relative one would resolve against Qi.
export function withBaseHref(html: string, url: string): string {
  if (!url) return html
  html = html.replace(/<base\b[^>]*>/gi, "")
  const tag = `<base href="${url.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">`
  const head = html.match(/<head[^>]*>/i)
  if (!head || head.index === undefined) return tag + html
  const at = head.index + head[0].length
  return html.slice(0, at) + tag + html.slice(at)
}
