import { useMemo } from 'react';

const FLAKES = 36;

/**
 * Falling snow over the whole page: a few dozen small dots and, for every third one, a snowflake shape that turns slowly, moved with CSS transforms only, so it costs no
 * network request, no image and almost no work. It ignores the pointer, is hidden from assistive
 * technology, stays under dialogs, and is not drawn when the visitor prefers reduced motion (see index.css).
 */
export default function Snowfall() {
  const flakes = useMemo(() => Array.from({ length: FLAKES }, (_, i) => {
    // spread evenly with a fixed pattern: the same snow on every visit, no random numbers to explain
    const size = 3 + ((i * 5) % 5);                       // 3 to 7 px
    return {
      key: i,
      style: {
        '--x': `${(i * 100) / FLAKES + ((i * 7) % 5)}%`,
        '--s': `${size}px`,
        '--o': (0.55 + ((i * 3) % 4) / 10).toFixed(2),
        '--d': `${9 + ((i * 7) % 9)}s`,                   // 9 to 17 s to fall
        '--delay': `-${(i * 13) % 17}s`,                  // already falling when the page opens
        '--drift': `${((i % 2) * 2 - 1) * (20 + ((i * 11) % 40))}px`,
      },
    };
  }), []);

  return (
    <div className="snowfall" aria-hidden="true" data-testid="snowfall">
      {flakes.map((f) => <span key={f.key} className={f.key % 3 === 0 ? 'snowflake snowflake--star' : 'snowflake'} style={f.style} />)}
    </div>
  );
}
