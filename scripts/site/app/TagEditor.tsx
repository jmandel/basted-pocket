/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { useEffect, useMemo, useRef, useState } from 'react';
import { TAG, writeTagChange } from '../../shared/tagChange.ts';

export interface TagChoices {
  id: string;
  title: string;
  tags: string[];
  /** Every tag in the collection, with how many recipes have it. */
  allTags: Array<[string, number]>;
  /** Likely ones it does not have. */
  otherTags: string[];
  /** The repository on GitHub. */
  repo: string;
}

/** Opens GitHub with a new file filled in. The build applies it to links.md. */
function proposal({ id, title, repo }: TagChoices, add: string[], remove: string[], made: number): string {
  const name = title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || id;
  const message = `Change tags of ${title}: ${[...add.map(t => `+${t}`), ...remove.map(t => `-${t}`)].join(' ')}`;
  // The time keeps two changes to one recipe apart, and in order.
  return `${repo}/new/main?${new URLSearchParams({ filename: `tag-changes/${name}-${made.toString(36)}.txt`, value: writeTagChange(title, { id, add, remove }), message })}`;
}

export function TagEditor({ data: d, onClose }: { data: TagChoices; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState(d.tags);
  const [made] = useState(() => Date.now());
  const [q, setQ] = useState('');
  useEffect(() => dialog.current!.showModal(), []);

  const typed = q.trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-');
  const counts = useMemo(() => new Map(d.allTags), [d]);
  const known = [...new Set([...d.allTags.map(([t]) => t), ...d.tags, ...chosen])];
  const listed = known.filter(t => t.toLowerCase().includes(typed));
  const isNew = !!typed && TAG.test(typed) && !known.some(t => t.toLowerCase() === typed);
  const toggle = (tag: string) => setChosen(chosen.includes(tag) ? chosen.filter(t => t !== tag) : [...chosen, tag]);
  const add = chosen.filter(t => !d.tags.includes(t));
  const remove = d.tags.filter(t => !chosen.includes(t));

  const chip = (t: string) => <button key={t} className="chip" type="button" aria-pressed={chosen.includes(t)} onClick={() => toggle(t)}>{t}{counts.has(t) && <> <span>{counts.get(t)}</span></>}</button>;
  return (
    <dialog ref={dialog} className="tag-editor" aria-labelledby="tag-editor-title" onClose={onClose} onClick={e => { if (e.target === dialog.current) dialog.current!.close(); }}>
      <form method="dialog" className="head"><h2 id="tag-editor-title">Tags for {d.title}</h2><button className="plain">Close</button></form>
      <div className="choices">
        <form onSubmit={e => {
          e.preventDefault();
          // Half a word means the tag it begins, not a new one. Adding one like that takes a tap.
          const match = listed.find(t => t.toLowerCase() === typed) ?? (listed.length === 1 ? listed[0] : !listed.length && isNew ? typed : undefined);
          if (!match) return;
          if (!chosen.includes(match)) toggle(match);
          setQ('');
        }}>
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find or add a tag" aria-label="Find or add a tag" autoCapitalize="none" autoComplete="off" enterKeyHint="done" />
        </form>
        {!typed && d.otherTags.length > 0 && <><h3>Suggested</h3><div className="tags">{d.otherTags.map(chip)}</div><h3>All tags</h3></>}
        <div className="tags">
          {listed.map(chip)}
          {isNew && <button className="chip" type="button" onClick={() => { toggle(typed); setQ(''); }}>Add “{typed}”</button>}
        </div>
      </div>
      <div className="propose">
        {add.length + remove.length > 0 ? (
          <>
            <p aria-live="polite">{add.length > 0 && <>Add <b>{add.join(', ')}</b>. </>}{remove.length > 0 && <>Remove <b>{remove.join(', ')}</b>. </>}<span className="how">GitHub opens with this filled in. Commit it there, and the site changes a couple of minutes later.</span></p>
            <a className="action" href={proposal(d, add, remove, made)} target="_blank" rel="noopener">Continue on GitHub</a>
          </>
        ) : <p>Tap a tag to add or remove it.</p>}
      </div>
    </dialog>
  );
}
