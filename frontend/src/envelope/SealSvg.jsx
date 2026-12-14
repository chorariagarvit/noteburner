import { useId } from 'react';
import { GLYPHS } from './choices';

// An irregular blob, like wax that was poured
const BLOB = 'M50 4c10 0 14 6 24 8s16 12 14 22 8 14 6 24-12 12-14 22-14 14-26 12-18-4-26-12-14-8-14-20 0-16 6-24 4-18 14-22 14-12 16-10z';

/** The red wax seal with a pressed ring and the chosen mark. Drawn from ids only: a letter is SVG text, never markup. */
export default function SealSvg({ design, emboss = true }) {
  const gradient = `nbe-shine-${useId().replaceAll(':', '')}`;
  let mark;
  if (design.seal === 'initial') {
    mark = <text className="wax-glyph" x="50" y="64" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="700" fontSize="42">{design.letter}</text>;
  } else {
    // a user's own seal is only an outline that was checked (never markup); until it is known the flame stands in
    const d = design.seal === 'own' ? design.sealPath || GLYPHS.flame : GLYPHS[design.seal];
    mark = <path className="wax-glyph" fillRule="evenodd" d={d} />;
  }
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={gradient} cx="35%" cy="30%" r="70%"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /></radialGradient>
      </defs>
      <path className="wax-body" d={BLOB} />
      <path className="wax-shine" d={BLOB} fill={`url(#${gradient})`} />
      <g className="emboss" style={emboss ? undefined : { opacity: 0 }}>
        <circle className="wax-ring" cx="50" cy="50" r="31" />
        <circle className="wax-ring" cx="50" cy="50" r="26" style={{ strokeWidth: 1, opacity: 0.6 }} />
        {mark}
      </g>
    </svg>
  );
}
