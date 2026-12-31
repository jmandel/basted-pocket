#!/usr/bin/env bun
/**
 * Applies the files in tag-changes/ to links.md and deletes them. The build runs this first, so a change committed on GitHub is on the site when it finishes.
 * Prints the commit message, or nothing when there was nothing to do.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { parseLinkLine } from './parseLinks.ts';
import { changeLine, readTagChange } from './shared/tagChange.ts';

const FOLDER = 'tag-changes';
const done: string[] = [];
if (existsSync(FOLDER)) {
  const lines = readFileSync('links.md', 'utf8').split('\n');
  // Oldest first: the names end in the time they were made.
  const made = (f: string) => parseInt(f.match(/-([0-9a-z]+)\.txt$/)?.[1] ?? '0', 36);
  for (const file of readdirSync(FOLDER).filter(f => f.endsWith('.txt')).sort((a, b) => made(a) - made(b))) {
    const change = readTagChange(readFileSync(`${FOLDER}/${file}`, 'utf8'));
    const at = change ? lines.flatMap((l, n) => (parseLinkLine(l)?.id === change.id ? [n] : [])) : [];
    if (!change || !at.length) {
      console.error(`${FOLDER}/${file} was left alone: ${change ? `no link has the id ${change.id}` : 'it does not say what to change'}`);
      continue;
    }
    for (const n of at) lines[n] = changeLine(lines[n]!, change);
    rmSync(`${FOLDER}/${file}`);
    const { user_title, original_url } = parseLinkLine(lines[at[0]!]!)!;
    done.push(`${user_title ?? original_url}: ${[...change.add.map(t => `+${t}`), ...change.remove.map(t => `-${t}`)].join(' ')}`);
  }
  if (done.length) writeFileSync('links.md', lines.join('\n'));
}
if (done.length) console.log(done.length === 1 ? `Change tags of ${done[0]}` : `Change tags of ${done.length} links\n\n${done.join('\n')}`);
