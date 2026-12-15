import SealSvg from './SealSvg';
import './stamp.css';

/**
 * The stamping on the seal (docs/ENVELOPE_DESIGN.md): wax, a brass stamp and the hand that holds it. Kept apart from the
 * scene so a recipient, who never sees a stamping, does not download it: only the sender's success page, the home page
 * picture and Envelope Studio pass it to the scene (as its `stamp` prop). `stampRun` on the scene plays it.
 */
export default function StampLayer({ design }) {
  return (
    <>
            <div className="shadow" aria-hidden="true" />
            <div className="drip" aria-hidden="true" />
            <div className="molten" aria-hidden="true"><SealSvg design={design} /></div>
            <div className="stamper" aria-hidden="true">
              <div className="tool"><div className="handle" /><div className="collar" /><div className="base" /></div>
              <svg className="hand" viewBox="0 0 116 130" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="nbe-h-skin" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#d9a07a"/><stop offset=".18" stopColor="#f0bd9a"/><stop offset=".4" stopColor="#f7cfb2"/><stop offset=".7" stopColor="#e5a781"/><stop offset="1" stopColor="#bf7f58"/>
    </linearGradient>
    <linearGradient id="nbe-h-back" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#f3c7a8"/><stop offset=".5" stopColor="#e2a982"/><stop offset="1" stopColor="#bb7a53"/>
    </linearGradient>
    <radialGradient id="nbe-h-knuckle" cx=".42" cy=".32" r=".75">
      <stop offset="0" stopColor="#fbdcc4"/><stop offset=".5" stopColor="#eeb48f"/><stop offset="1" stopColor="#d28e68" stopOpacity="0"/>
    </radialGradient>
    <linearGradient id="nbe-h-thumb" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#f8d3b6"/><stop offset=".55" stopColor="#e9ae88"/><stop offset="1" stopColor="#c0805a"/>
    </linearGradient>
    <linearGradient id="nbe-h-nail" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3ec"/><stop offset=".6" stopColor="#f3cfc0"/><stop offset="1" stopColor="#e2a999"/></linearGradient>
    <linearGradient id="nbe-h-sleeve" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#4c423b"/><stop offset=".55" stopColor="#352d28"/><stop offset="1" stopColor="#211b16"/></linearGradient>
    <linearGradient id="nbe-h-cuff" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fdfaf4"/><stop offset=".6" stopColor="#e9e3d7"/><stop offset="1" stopColor="#bdb5a6"/></linearGradient>
    <linearGradient id="nbe-h-fadeGrad" gradientUnits="userSpaceOnUse" x1="80" y1="0" x2="98" y2="0"><stop offset="0" stopColor="#000"/><stop offset="1" stopColor="#fff"/></linearGradient>
    <mask id="nbe-h-fade" maskUnits="userSpaceOnUse" x="40" y="30" width="90" height="110"><rect x="40" y="30" width="90" height="110" fill="url(#nbe-h-fadeGrad)"/></mask>
    <filter id="nbe-h-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.1"/></filter>
  </defs>

  {/* sleeve and cuff */}
  <polygon points="80,16 114,30 236,-118 196,-160" fill="url(#nbe-h-sleeve)"/>
  <g stroke="#14100c" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".45" filter="url(#nbe-h-soft)">
    <path d="M94 4 C112 -10 130 -24 148 -46"/><path d="M106 12 C126 -8 146 -30 166 -58"/><path d="M118 20 C142 -6 164 -36 186 -72"/>
  </g>
  <polygon points="74,24 118,40 134,20 90,4" fill="url(#nbe-h-cuff)"/>
  <path d="M74 24 L118 40" stroke="#a79e90" strokeWidth="1" opacity=".7"/>

  {/* wrist and a full, fleshy back of the hand */}
  <path d="M76 30 C84 24 100 28 110 38 L114 58 C102 66 84 64 72 56 Z" fill="url(#nbe-h-back)"/>
  <path d="M52 62 C48 44 66 32 88 34 C106 36 116 54 116 74 L116 104 C116 118 106 126 94 124 L64 118 C54 114 50 104 50 94 Z" fill="url(#nbe-h-back)"/>
  <g stroke="#a96a47" strokeWidth="1.4" strokeLinecap="round" fill="none" opacity=".35" filter="url(#nbe-h-soft)">
    <path d="M70 44 C78 52 88 58 98 60"/><path d="M82 40 C90 48 100 54 108 58"/>
  </g>
  <path d="M66 44 C82 36 102 40 110 54" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".3" filter="url(#nbe-h-soft)"/>

  {/* four thick fingers, curled round the handle: index at the top, little finger at the bottom */}
  <g>
    <path d="M110 54 C92 51 62 51 38 52 C25 52.6 17 58 17 63 C17 69 25 72 38 72.6 C62 73.4 92 73.4 110 72 Z" fill="url(#nbe-h-skin)"/>
    <path d="M110 72 C92 70 62 70.4 40 71 C27 71.6 19 77 19 82 C19 88 27 91 40 91.6 C62 92.4 92 92.4 110 91 Z" fill="url(#nbe-h-skin)"/>
    <path d="M110 91 C92 89 66 89.4 44 90 C31 90.6 22 96 22 100.6 C22 106.4 31 109.6 44 110 C66 110.8 92 110.8 110 109.6 Z" fill="url(#nbe-h-skin)"/>
    <path d="M108 109 C92 107.6 70 108 50 108.6 C38 109 30 113 30 117 C30 122 38 124.6 50 125 C70 125.6 92 125.6 108 124.6 C113 122 113 112 108 109 Z" fill="url(#nbe-h-skin)"/>
    {/* soft shadow where one finger rests on the next */}
    <g stroke="#6b3a22" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity=".38" filter="url(#nbe-h-soft)">
      <path d="M26 73.4 C56 74.6 90 74.6 108 73"/><path d="M28 92.4 C58 93.6 90 93.6 108 92"/><path d="M36 110.8 C62 111.8 90 111.8 106 110.6"/>
    </g>
    {/* light along the top of each finger */}
    <g stroke="#fff" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity=".42" filter="url(#nbe-h-soft)">
      <path d="M30 56.4 C56 55 88 55 104 56.6"/><path d="M32 75.4 C58 74 88 74 104 75.4"/><path d="M36 94.4 C62 93 90 93 104 94.4"/><path d="M42 112.4 C66 111.2 90 111.2 102 112.4"/>
    </g>
    {/* one soft fold at the middle joint of each finger, no hard lines */}
    <g stroke="#a8694a" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".3" filter="url(#nbe-h-soft)">
      <path d="M70 56 Q67.6 63 70 70"/><path d="M70 75 Q67.6 82 70 89"/><path d="M72 94 Q69.8 101 72 108"/><path d="M74 112 Q72 118 74 123"/>
    </g>
  </g>

  {/* the back of the hand carries on over the base of the fingers, so they merge into it */}
  <path d="M52 62 C48 44 66 32 88 34 C106 36 116 54 116 74 L116 104 C116 118 106 126 94 124 L64 118 C54 114 50 104 50 94 Z" fill="url(#nbe-h-back)" mask="url(#nbe-h-fade)" opacity=".92"/>

  {/* knuckles */}
  <g>
    <ellipse cx="102" cy="63" rx="11" ry="10.5" fill="url(#nbe-h-knuckle)"/><ellipse cx="104" cy="82" rx="11" ry="10.5" fill="url(#nbe-h-knuckle)"/>
    <ellipse cx="104" cy="100" rx="10.6" ry="10" fill="url(#nbe-h-knuckle)"/><ellipse cx="100" cy="116" rx="9.6" ry="8.6" fill="url(#nbe-h-knuckle)"/>
  </g>

  {/* the thumb of a right hand: along the front of the handle, from the top down, its nail at the tip */}
  <path d="M18 58 C20 51 31 50 34 57 C37 66 36 80 35 92 C34 104 34 112 28 117 C22 121 15 117 14 108 C13 96 14 80 15 69 C15 64 16 60 18 58 Z" fill="url(#nbe-h-thumb)"/>
  <path d="M35 62 C36 80 35 98 30 114" stroke="#6b3a22" strokeWidth="2.6" strokeLinecap="round" fill="none" opacity=".34" filter="url(#nbe-h-soft)"/>
  <path d="M19 62 C16 78 17 98 22 112" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" fill="none" opacity=".42" filter="url(#nbe-h-soft)"/>
  <g stroke="#a8694a" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".32" filter="url(#nbe-h-soft)"><path d="M15 82 Q24.5 86 34.5 82"/><path d="M15.4 86 Q24.5 89.4 34 86"/></g>
  <path d="M17.6 106 C17.4 99 22 96.6 26.6 98 C31 100.4 31.4 108 28.6 113 C25.4 116.6 18.6 114.6 17.6 106 Z" fill="url(#nbe-h-nail)" stroke="#c58f80" strokeWidth=".6"/>
  <path d="M21 101 C23 99.6 26 99.6 28 101" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity=".7"/>
</svg>
            </div>
          </>
  );
}
