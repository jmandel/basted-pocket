/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { useState } from 'react';
import { useBeforePaint } from './Home.tsx';

/** Without onChange, the search opens the list with what was typed. */
export function Header({ label, value, onChange }: { label: string; value?: string; onChange?: (value: string) => void }) {
  // Going back to the list keeps the filters it had.
  const [list, setList] = useState('');
  useBeforePaint(() => { if (!onChange) setList(sessionStorage.getItem('list') ?? ''); }, []);
  return (
    <header className="top">
      <div className="wrap">
        <a className="brand" href={list ? `./?${list}` : './'}>👨‍🍳 Basted Pocket</a>
        <form className="search" action="./" role="search" onSubmit={onChange && (e => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); })}>
          <input name="q" type="search" placeholder={label} aria-label={label} autoComplete="off" enterKeyHint="search" {...(onChange ? { value, onChange: e => onChange(e.target.value) } : {})} />
        </form>
      </div>
    </header>
  );
}
