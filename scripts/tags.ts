#!/usr/bin/env bun
/**
 * What the site has learned from the tags in links.md.
 *   bun run tags                 how often each tag is guessed right, for recipes the model has not seen
 *   bun run tags missing         recipes where a tag may have been forgotten
 */
import './site/catalog.ts';
import { loadEntries } from './site/data.ts';
import { learnTags } from './site/tagModel.ts';

const { scores } = learnTags(loadEntries());
if (process.argv[2] === 'missing') {
  const missing = new Map<string, { title: string; tags: string[]; id: string; has: string[] }>();
  for (const s of scores) for (const e of s.missing) missing.set(e.id, { id: e.id, title: e.title, has: e.tags, tags: [...(missing.get(e.id)?.tags ?? []), s.tag] });
  for (const m of missing.values()) console.log(`${m.id}  ${m.title}: maybe ${m.tags.join(', ')} (has ${m.has.join(', ')})`);
} else {
  for (const s of scores) console.log(`${s.tag}: on ${s.count} recipes. ${s.sure > 1 ? 'Too few or too varied to tick by itself' : `Ticked by itself from ${Math.round(s.sure * 100)}%: finds ${s.right}, and ${s.wrong} that do not have it`}`);
}
