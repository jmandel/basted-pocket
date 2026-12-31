/** Keeps addresses working from when this site was at /new and the old one was at the top. */
import { copyFileSync, mkdirSync, writeFileSync } from 'fs';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** GitHub Pages cannot redirect, so a small page does. Filters and places on the page come along. */
const redirect = (to: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Basted Pocket has moved</title>
<link rel="canonical" href="${esc(to)}"><script>location.replace(${JSON.stringify(to)}+location.search+location.hash)</script><noscript><meta http-equiv="refresh" content="0;url=${esc(to)}"></noscript>
</head><body><p><a href="${esc(to)}">This page has moved.</a></p></body></html>
`;

export function keepOldAddresses(out: string, links: Array<{ id: string; saved: boolean }>, tags: string[]): void {
  const put = (path: string, to: string) => writeFileSync(`${out}/${path}`, redirect(to));
  for (const folder of ['new', 'articles', 'tags', 'types']) mkdirSync(`${out}/${folder}`, { recursive: true });

  put('new/index.html', '../');
  put('new/ingredients.html', '../ingredients.html');
  for (const l of links) {
    if (l.saved) put(`new/${l.id}.html`, `../${l.id}.html`);
    put(`articles/${l.id}.html`, l.saved ? `../${l.id}.html` : `../old/articles/${l.id}.html`);
  }
  for (const t of tags) put(`tags/${t}.html`, `../?tag=${encodeURIComponent(t)}`);
  put('types/recipe.html', '../');
  put('download.html', 'old/download.html');
  // Phones with version 2.4 of the app or older ask for the first of these.
  for (const file of ['tag-model.json', 'llms.txt', 'index.json']) copyFileSync(`${out}/${file}`, `${out}/new/${file}`);
  // Takes the place of the one that kept pages from /new for reading offline, and then leaves.
  writeFileSync(`${out}/new/sw.js`, `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  const cache = await caches.open('pocket-1');
  for (const request of await cache.keys()) if (request.url.startsWith(registration.scope)) await cache.delete(request);
  await registration.unregister();
})()));
`);
}
