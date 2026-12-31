import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { parseLinkLine } from '../parseLinks.ts';
import { changeLine, readTagChange, writeTagChange } from '../shared/tagChange.ts';

const id = '65d8c784a31bebbc';
test('what the site writes, the build reads', () => {
  for (const c of [{ id, add: ['dessert', 'tried-and-true'], remove: [] }, { id, add: [], remove: ['cake'] }, { id, add: ['a'], remove: ['b', 'c'] }]) expect(readTagChange(writeTagChange('Pie: add: x', c))).toEqual(c);
  expect(readTagChange(`id: ${id}\nadd: #one, two`)).toEqual({ id, add: ['one', 'two'], remove: [] });
  for (const bad of ['', 'id: nope\nadd: x', `id: ${id}`, `id: ${id}\nadd: $(rm)`]) expect(readTagChange(bad)).toBeUndefined();
});

test('only the tags of a line change', () => {
  const change = { id, add: ['new'], remove: ['old'] };
  expect(changeLine('- https://x.com/a#frag #old #keep', change)).toBe('- https://x.com/a#frag #keep #new');
  expect(changeLine('- [Pie #1 (easy)](https://x.com/a) #old @note:Added_to_Pocket_on_2024-01-28', change)).toBe('- [Pie #1 (easy)](https://x.com/a) #new @note:Added_to_Pocket_on_2024-01-28');
  expect(changeLine('- https://x.com/a', change)).toBe('- https://x.com/a #new');
});

test('every line of links.md survives a change and its undoing', () => {
  for (const line of readFileSync('links.md', 'utf8').split('\n').filter(l => parseLinkLine(l))) {
    const tagged = changeLine(line, { id, add: ['zzz'], remove: [] });
    expect(parseLinkLine(tagged)).toEqual({ ...parseLinkLine(line)!, user_tags: [...new Set(parseLinkLine(line)!.user_tags), 'zzz'] });
    expect(changeLine(tagged, { id, add: [], remove: ['zzz'] })).toBe(line.trimEnd());
  }
});

let folder = '';
beforeEach(() => { folder = mkdtempSync(`${tmpdir()}/basted-`); mkdirSync(`${folder}/tag-changes`); });
afterEach(() => rmSync(folder, { recursive: true }));
test('the build applies changes in order, deletes them, and leaves what it cannot read', () => {
  const link = parseLinkLine('- https://example.com/pie #cake')!;
  writeFileSync(`${folder}/links.md`, '# Links\n\n- https://example.com/other #soup\n- https://example.com/pie #cake\n');
  writeFileSync(`${folder}/tag-changes/pie-b.txt`, writeTagChange('Pie', { id: link.id, add: [], remove: ['nuts'] }));
  writeFileSync(`${folder}/tag-changes/pie-a.txt`, writeTagChange('Pie', { id: link.id, add: ['nuts', 'dessert'], remove: ['cake'] }));
  writeFileSync(`${folder}/tag-changes/lost-c.txt`, writeTagChange('Lost', { id, add: ['x'], remove: [] }));
  const run = () => Bun.spawnSync(['bun', `${import.meta.dir}/../applyTagChanges.ts`], { cwd: folder });
  expect(run().stdout.toString()).toBe('Change tags of 2 links\n\nhttps://example.com/pie: +nuts +dessert -cake\nhttps://example.com/pie: -nuts\n');
  expect(readFileSync(`${folder}/links.md`, 'utf8')).toBe('# Links\n\n- https://example.com/other #soup\n- https://example.com/pie #dessert\n');
  expect(readdirSync(`${folder}/tag-changes`)).toEqual(['lost-c.txt']);
  expect(run().stdout.toString()).toBe('');
});
