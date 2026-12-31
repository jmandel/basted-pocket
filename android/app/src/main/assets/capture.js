// Reads the page that is showing: its recipe data, its details and its text. SHARED_URL is filled in by PageReader.
(() => {
  const meta = (...names) => {
    for (const n of names) {
      const m = document.querySelector(`meta[property="${n}"], meta[name="${n}"]`);
      if (m && m.content.trim()) return m.content.trim();
    }
  };
  // The same as canonicalizeUrl in scripts/parseLinks.ts, so the build finds the page under the same id.
  const link = new URL(SHARED_URL);
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(p => link.searchParams.delete(p));

  link.hash = '';

  const data = [];
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { data.push(JSON.parse(s.textContent)); } catch { /* A block the site wrote wrongly. */ }
  }
  let recipe;
  const look = o => {
    if (Array.isArray(o)) return o.forEach(look);
    if (!o || typeof o !== 'object') return;
    const lines = [o.recipeIngredient || []].flat().map(String);
    if ([o['@type']].flat().includes('Recipe') && lines.length > (recipe ? recipe.ingredients : 0)) recipe = { name: String(o.name || ''), ingredients: lines.length, lines };
    Object.values(o).forEach(look);
  };
  look(data);

  // Paragraphs only. Menus, forms and account details are left out, and so is everything but the words.
  const longest = [...document.querySelectorAll('article')].sort((a, b) => b.textContent.length - a.textContent.length)[0];
  const root = (document.querySelector('main') || longest || document.body).cloneNode(true);
  root.querySelectorAll('script, style, nav, header, footer, aside, form, button, input, textarea, select, iframe, svg, noscript, dialog, template, [contenteditable]').forEach(e => e.remove());
  const inline = new Set(['A', 'ABBR', 'B', 'CITE', 'CODE', 'EM', 'FONT', 'I', 'LABEL', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'WBR']);
  const text = [];
  let run = '';
  const flush = () => { const t = run.replace(/\s+/g, ' ').trim(); if (t) text.push(t); run = ''; };
  const walk = n => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) run += c.data;
      else if (c.nodeType === 1) { const block = !inline.has(c.tagName); if (block) flush(); walk(c); if (block) flush(); }
    }
  };
  walk(root);
  flush();

  return {
    link: link.toString(), at: location.href, title: document.title.trim(), data, recipe, text,
    description: meta('description', 'og:description'), author: meta('author', 'article:author'),
    published: meta('article:published_time', 'date'), image: meta('og:image', 'twitter:image'),
  };
})()
