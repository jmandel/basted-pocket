/** A change to one link's tags, as a small file someone commits on GitHub. The site writes it and the build applies it to links.md. */
export interface TagChange { id: string; add: string[]; remove: string[] }

export const TAG = /^[\w-]+$/;

export const writeTagChange = (title: string, c: TagChange) => [
  `Tags for ${title}`, '', `id: ${c.id}`, c.add.length && `add: ${c.add.join(' ')}`, c.remove.length && `remove: ${c.remove.join(' ')}`, '',
].filter(l => l !== 0).join('\n');

/** Undefined when the file does not say which link, or changes nothing. */
export function readTagChange(text: string): TagChange | undefined {
  const field = (name: string) => text.match(new RegExp(`^${name}:(.*)$`, 'im'))?.[1]?.trim() ?? '';
  const list = (name: string) => field(name).split(/[\s,]+/).map(t => t.replace(/^#/, '')).filter(t => TAG.test(t));
  const change = { id: field('id'), add: list('add'), remove: list('remove') };
  return /^[0-9a-f]{16}$/.test(change.id) && change.add.length + change.remove.length ? change : undefined;
}

/** The same line of links.md with its tags changed. The link, its title and its note stay. */
export function changeLine(line: string, { add, remove }: TagChange): string {
  const link = line.match(/^\s*- (?:\[.*?\]\(\S+\)(?=\s|$)|\S+)/)?.[0];
  if (!link) return line;
  const after = line.slice(link.length);
  const tags = [...after.matchAll(/(?<=\s)#([\w-]+)/g)].map(m => m[1]!);
  const rest = after.replace(/\s#[\w-]+/g, '').trim();
  const next = [...new Set([...tags, ...add])].filter(t => !remove.includes(t) || add.includes(t));
  return [link, ...next.map(t => `#${t}`), rest].filter(Boolean).join(' ');
}
