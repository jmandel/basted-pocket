/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { useEffect, useState } from 'react';

/** A small picture at once, then the full-quality one that fits the screen, over it. `widths` are the full sizes there are. */
export function Photo({ id, widths, sizes }: { id: string; widths: number[]; sizes: string }) {
  const [up, setUp] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // The full photo waits for the page's script, so on a slow connection the page can be used first.
  useEffect(() => setUp(true), []);
  return (
    <span className="photo">
      <img src={`img/${id}-small.avif`} alt="" width={400} height={267} loading="lazy" decoding="async" />
      {up && <img className={loaded ? 'full loaded' : 'full'} src={`img/${id}-${widths[0]}.avif`} srcSet={widths.map(w => `img/${id}-${w}.avif ${w}w`).join(', ')} sizes={sizes}
        alt="" loading="lazy" decoding="async" onLoad={() => setLoaded(true)} />}
    </span>
  );
}
