/* CORE logo: a glossy red apple with a C cut deep into it.
   Built as SVG so the menu can animate it and the icon is drawn from the
   same artwork. CoreLogo.svg(id) returns markup; ids keep gradients unique. */
(function (root) {
    // The fruit: two full shoulders, a dimple at the stem, a soft cleft at the base.
    const BODY = 'M150,96 C132,80 100,72 74,82 C36,96 18,138 20,182 C23,232 46,276 78,302 C98,318 116,322 132,314 C141,310 146,307 150,307 C154,307 159,310 168,314 C184,322 202,318 222,302 C254,276 277,232 280,182 C282,138 264,96 226,82 C200,72 168,80 150,96 Z';
    const STEM = 'M148,98 C147,80 150,60 162,40 C164,37 168,38 168,42 C160,60 156,78 157,99 Z';
    const LEAF = 'M160,78 C164,46 192,20 236,16 C238,16 239,17 239,19 C234,58 204,82 160,78 Z';
    const VEIN = 'M164,74 C186,58 206,40 230,22';

    // The C: a thick ring with its mouth open to the right.
    function cPath(cx, cy, R, r, open) {
        const a0 = open, a1 = 2 * Math.PI - open;
        const P = (rad, a) => [cx + rad * Math.cos(a), cy - rad * Math.sin(a)].map(v => v.toFixed(2)).join(',');
        // outer arc from a0 round the left to a1, then the inner arc back
        return `M${P(R, a0)} A${R},${R} 0 1,0 ${P(R, a1)} L${P(r, a1)} A${r},${r} 0 1,1 ${P(r, a0)} Z`;
    }
    const C = cPath(150, 204, 76, 40, 0.72);

    function svg(id, opts) {
        opts = opts || {};
        const i = id || 'cl';
        return `<svg viewBox="0 0 300 340" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs>
  <radialGradient id="${i}-body" cx="36%" cy="30%" r="80%">
    <stop offset="0" stop-color="#ff8a96"/>
    <stop offset="0.22" stop-color="#ff3d55"/>
    <stop offset="0.58" stop-color="#e0102f"/>
    <stop offset="0.86" stop-color="#8c0519"/>
    <stop offset="1" stop-color="#4a020c"/>
  </radialGradient>
  <linearGradient id="${i}-rim" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffd0d6" stop-opacity="0.9"/>
    <stop offset="0.45" stop-color="#ff6a7c" stop-opacity="0.15"/>
    <stop offset="0.8" stop-color="#ff2a48" stop-opacity="0.25"/>
    <stop offset="1" stop-color="#ff9aa6" stop-opacity="0.85"/>
  </linearGradient>
  <linearGradient id="${i}-leaf" x1="0" y1="1" x2="1" y2="0">
    <stop offset="0" stop-color="#b80f2a"/>
    <stop offset="0.55" stop-color="#ff4a62"/>
    <stop offset="1" stop-color="#ffb3bd"/>
  </linearGradient>
  <linearGradient id="${i}-stem" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#3a0a10"/><stop offset="1" stop-color="#8a2a33"/>
  </linearGradient>
  <linearGradient id="${i}-cut" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#16000a"/>
    <stop offset="0.6" stop-color="#2c0410"/>
    <stop offset="1" stop-color="#5a0a1a"/>
  </linearGradient>
  <linearGradient id="${i}-bevel" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity="0.9"/>
    <stop offset="0.5" stop-color="#000" stop-opacity="0"/>
    <stop offset="0.75" stop-color="#ff9fac" stop-opacity="0"/>
    <stop offset="1" stop-color="#ffc4cc" stop-opacity="0.95"/>
  </linearGradient>
  <radialGradient id="${i}-core" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="#fff2c8" stop-opacity="0.95"/>
    <stop offset="0.35" stop-color="#ff6f7f" stop-opacity="0.55"/>
    <stop offset="1" stop-color="#ff2040" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="${i}-gloss" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity="0.75"/>
    <stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="${i}-sweep" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fff" stop-opacity="0"/>
    <stop offset="0.5" stop-color="#fff" stop-opacity="0.55"/>
    <stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </linearGradient>
  <clipPath id="${i}-clip"><path d="${BODY}"/></clipPath>
  <filter id="${i}-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6"/></filter>
  <filter id="${i}-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
</defs>
<ellipse cx="150" cy="326" rx="104" ry="9" fill="#000" opacity="0.55" filter="url(#${i}-blur)"/>
<path d="${STEM}" fill="url(#${i}-stem)"/>
<path d="${LEAF}" fill="url(#${i}-leaf)"/>
<path d="${VEIN}" fill="none" stroke="#7a0618" stroke-width="2.2" stroke-linecap="round" opacity="0.55"/>
<path d="M170,66 C190,48 212,30 234,19" fill="none" stroke="#ffe3e7" stroke-width="1.4" stroke-linecap="round" opacity="0.6"/>
<path d="${BODY}" fill="url(#${i}-body)"/>
<g clip-path="url(#${i}-clip)">
  <ellipse cx="96" cy="300" rx="120" ry="60" fill="#3a0008" opacity="0.45" filter="url(#${i}-blur)"/>
  <path d="${C}" fill="url(#${i}-cut)"/>
  <path d="${C}" fill="none" stroke="url(#${i}-bevel)" stroke-width="5"/>
  <circle class="core-glow" cx="150" cy="204" r="34" fill="url(#${i}-core)"/>
  <path d="M56,120 C70,92 104,84 128,96 C110,104 86,122 76,150 C70,170 52,160 56,120 Z" fill="url(#${i}-gloss)" opacity="0.85"/>
  <ellipse cx="226" cy="132" rx="16" ry="30" transform="rotate(28 226 132)" fill="#fff" opacity="0.16" filter="url(#${i}-soft)"/>
  ${opts.sweep ? `<rect class="logo-sweep" x="-160" y="0" width="110" height="340" fill="url(#${i}-sweep)" transform="skewX(-18)"/>` : ''}
</g>
<path d="${BODY}" fill="none" stroke="url(#${i}-rim)" stroke-width="2.4"/>
</svg>`;
    }
    root.CoreLogo = { svg, BODY, C };
})(window);
