/** Keeps the old site's addresses working, from before it moved to /old. */
import { mkdirSync, writeFileSync } from 'fs';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** GitHub Pages cannot redirect, so a small page does. */
const redirect = (to: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Basted Pocket has moved</title>
<link rel="canonical" href="${esc(to)}"><script>location.replace(${JSON.stringify(to)})</script><noscript><meta http-equiv="refresh" content="0;url=${esc(to)}"></noscript>
</head><body><p><a href="${esc(to)}">This page has moved.</a></p></body></html>
`;

export function keepOldAddresses(out: string, links: Array<{ id: string; saved: boolean }>, tags: string[]): void {
  const put = (path: string, to: string) => writeFileSync(`${out}/${path}`, redirect(to));
  for (const folder of ['articles', 'tags', 'types']) mkdirSync(`${out}/${folder}`, { recursive: true });

  for (const l of links) put(`articles/${l.id}.html`, l.saved ? `../${l.id}.html` : `../old/articles/${l.id}.html`);
  for (const t of tags) put(`tags/${t}.html`, `../?tag=${encodeURIComponent(t)}`);
  put('types/recipe.html', '../');
  put('download.html', 'old/download.html');
}
