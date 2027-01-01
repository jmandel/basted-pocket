/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { useState } from 'react';
import { useBeforePaint } from './Home.tsx';

/** Without onChange, the search opens the list with what was typed. */
export function Header({ label, here, value, onChange }: { label: string; here?: 'recipes' | 'ingredients'; value?: string; onChange?: (value: string) => void }) {
  // Going back to the list keeps the filters it had.
  const [list, setList] = useState('');
  useBeforePaint(() => { if (here !== 'recipes') setList(sessionStorage.getItem('list') ?? ''); }, []);
  const recipes = list ? `./?${list}` : './';
  return (
    <header className="top">
      <div className="wrap">
        <a className="brand" href={recipes} aria-label="Basted Pocket">👨‍🍳 <span>Basted Pocket</span></a>
        <nav><a href={recipes} aria-current={here === 'recipes' ? 'page' : undefined}>Recipes</a><a href="ingredients.html" aria-current={here === 'ingredients' ? 'page' : undefined}>Ingredients</a><a href="explore.html">Explore</a></nav>
        <form className="search" action="./" role="search" onSubmit={onChange && (e => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); })}>
          <input name="q" type="search" placeholder={label} aria-label={label} autoComplete="off" enterKeyHint="search" {...(onChange ? { value, onChange: e => onChange(e.target.value) } : {})} />
        </form>
      </div>
    </header>
  );
}
