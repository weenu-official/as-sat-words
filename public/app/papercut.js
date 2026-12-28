// A's Saturday paper-cut character and stickers for the app (generated from docs/brand/papercut-kit.js).
// Each picture is a self-contained SVG data URL, so it can sit in an <img> anywhere.
(function(){
// A's Saturday paper-cut character and stickers, minimal edition (2026-12-28).
// Cool, not cute: dash eyes, no smiles or blush, fewer arms, no pink. Needs the SVG defs:
// filters #torn and #tornS, and path #body (see docs/mockups/brand-kit-v2.html).
const I = '#24211F', Y = '#F2C230', C = '#FFFDF8', K = '#D8C29C', B = '#A9C0D2';
const torn = (inner, s = 'torn') => `<g filter="url(#${s})">${inner}</g>`;
const tape = (x, y, w, a) => `<rect x="${x}" y="${y}" width="${w}" height="15" fill="#E4DCCB" opacity=".85" transform="rotate(${a} ${x + w / 2} ${y + 7})"/>`;
// arm strip from shoulder (x,y) toward angle a (deg, 0 = right, 90 = down)
const arm = (x, y, a, l = 40, f = C) => `<rect x="0" y="-6.5" width="${l}" height="13" rx="6.5" fill="${f}" transform="translate(${x} ${y}) rotate(${a})"/>`;
const ink = (d, w = 2.8) => `<g fill="none" stroke="${I}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</g>`;
const FACE = {
  still: ink('<path d="M90 98v11M110 98v11"/>'),                       // default: two dashes
  focus: ink('<path d="M93 103v9M113 103v9"/>'),                       // looking down at the card
  side: ink('<path d="M95 99v10M115 99v10"/>'),                        // looking aside
  flat: ink('<path d="M85 104h10M105 104h10"/>'),                      // deadpan / eyes closed
  smirk: ink('<path d="M90 98v11M110 98v11M100 120h7"/>'),             // done: tiny one-sided line
  shades: `<g fill="${I}"><rect x="78" y="96" width="20" height="12" rx="3"/><rect x="102" y="96" width="20" height="12" rx="3"/></g>${ink('<path d="M98 100h4"/>', 2.2)}`,
};
const char = (o) => `<svg width="${o.w || 170}" height="${(o.w || 170) * 1.15}" viewBox="0 0 200 230" overflow="visible">
 ${o.back || ''}${torn((o.arms || '') + `<use href="#body" fill="${C}"/>` + (o.props || ''))}
 ${tape(72, 22, 50, -6)}${FACE[o.f]}${o.over || ''}</svg>`;
const DOWN = arm(60, 146, 105, 34) + arm(140, 146, 75, 34);
const POSES = [
  ['standing', '시작 화면, 빈 화면', { f: 'still', arms: DOWN }],
  ['studying', '학습 카드 불러오는 중', { f: 'focus', arms: arm(62, 146, 40, 34) + arm(138, 146, 140, 34), props: `<rect x="64" y="150" width="76" height="50" fill="${K}" transform="rotate(-5 100 175)"/><rect x="74" y="168" width="44" height="4" fill="${I}" transform="rotate(-5 100 175)"/><rect x="74" y="180" width="30" height="4" fill="${I}" opacity=".5" transform="rotate(-5 100 175)"/>` }],
  ['hmm', '검색 결과 없음', { f: 'side', arms: DOWN, back: torn(`<text x="150" y="74" font-family="Jost" font-weight="800" font-size="60" fill="${Y}">?</text>`, 'tornS') }],
  ['done', '오늘 끝', { f: 'smirk', arms: arm(60, 146, 105, 34) + arm(138, 126, -82, 50), props: `<rect x="128" y="60" width="22" height="22" rx="6" fill="${C}"/>`, back: torn(`<path d="M150 22l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z" fill="${Y}"/>`, 'tornS') }],
  ['Saturday', '토요일 · 할 일 없음', { f: 'shades', arms: DOWN, back: torn(`<circle cx="156" cy="46" r="28" fill="${Y}"/>`, 'tornS') }],
  ['cheer', '응원 받았을 때', { f: 'still', arms: arm(60, 146, 105, 34) + arm(140, 128, -60, 46), props: `<circle cx="164" cy="88" r="12" fill="${Y}"/>`, over: ink('<path d="M176 70l6-6M182 84h8"/>', 2.4) }],
  ['not yet', '"Not yet" 누른 뒤', { f: 'flat', arms: arm(56, 140, 160, 36) + arm(144, 140, 20, 36) }],
  ['reminder', '밤 8시 알림', { f: 'flat', arms: DOWN, back: torn(`<path d="M168 30a22 22 0 1 0 14 38a18 18 0 1 1-14-38z" fill="${K}"/>`, 'tornS') }],
];
// stickers, 100x100. Pink removed: the heart is kraft and only used for cheers from parents.
const ST = [
  ['done', `<rect x="16" y="16" width="68" height="68" fill="${C}"/>`, ink('<path d="M30 52l13 13 28-30"/>', 6)],
  ['streak', `<path d="M50 8c4 14 22 22 22 44a22 22 0 0 1-44 0c0-12 8-16 10-26 4 6 6 10 6 14 4-8 6-18 6-32z" fill="${Y}"/><path d="M50 50c3 6 10 10 10 18a10 10 0 0 1-20 0c0-6 6-10 10-18z" fill="${I}"/>`, ''],
  ['bolt', `<path d="M58 6L22 56h24l-8 38 40-54H54z" fill="${Y}"/>`, ''],
  ['star', `<path d="M50 8l11 26 28 2-21 18 7 28-25-15-25 15 7-28-21-18 28-2z" fill="${Y}"/>`, ''],
  ['league', `<path d="M28 18h44v18c0 14-10 24-22 24S28 50 28 36z" fill="${Y}"/><rect x="44" y="58" width="12" height="14" fill="${K}"/><rect x="32" y="72" width="36" height="10" fill="${I}"/>`, ''],
  ['sun', `<circle cx="50" cy="50" r="22" fill="${Y}"/>${[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<rect x="78" y="46" width="14" height="8" rx="2" fill="${K}" transform="rotate(${a} 50 50)"/>`).join('')}`, ''],
  ['high five', `<path d="M30 58c0-10 4-14 8-14V22c0-5 8-5 8 0v18-24c0-5 8-5 8 0v24-20c0-5 8-5 8 0v22-14c0-5 8-5 8 0v30c0 16-10 26-24 26S30 74 30 58z" fill="${Y}"/>`, ''],
  ['from parents', `<path d="M50 84C20 64 12 48 14 36c2-14 20-20 36-4 16-16 34-10 36 4 2 12-6 28-36 48z" fill="${K}"/>`, ''],
  ['words', `<rect x="18" y="22" width="64" height="58" fill="${I}"/><rect x="24" y="28" width="52" height="46" fill="${C}"/>`, `<text x="30" y="58" font-family="Jost" font-weight="800" font-size="22" fill="${I}">Aa</text><path d="M30 66h36" stroke="${B}" stroke-width="2"/>`],
  ['Free Sat.', `<circle cx="50" cy="50" r="38" fill="${C}"/>`, `<circle cx="50" cy="50" r="33" fill="none" stroke="${I}" stroke-width="2"/><text x="50" y="47" text-anchor="middle" font-family="Jost" font-weight="700" font-size="13" fill="${I}">FREE</text><text x="50" y="62" text-anchor="middle" font-family="Jost" font-weight="700" font-size="11" fill="${I}">SATURDAY</text><circle cx="72" cy="30" r="5" fill="${Y}"/>`],
];
const sticker = (s, w = 86, f = 'torn') => `<svg width="${w}" height="${w}" viewBox="0 0 100 100" overflow="visible">${torn(s[1], f)}${s[2]}</svg>`;

const DEFS="<filter id=\"torn\" x=\"-15%\" y=\"-15%\" width=\"130%\" height=\"130%\"><feTurbulence type=\"fractalNoise\" baseFrequency=\".08\" numOctaves=\"4\" seed=\"11\"/><feDisplacementMap in=\"SourceGraphic\" scale=\"4.5\"/><feDropShadow dx=\"1.2\" dy=\"2.2\" stdDeviation=\"1.8\" flood-color=\"#5a4630\" flood-opacity=\".26\"/></filter><filter id=\"tornS\" x=\"-15%\" y=\"-15%\" width=\"130%\" height=\"130%\"><feTurbulence type=\"fractalNoise\" baseFrequency=\".12\" numOctaves=\"3\" seed=\"5\"/><feDisplacementMap in=\"SourceGraphic\" scale=\"2.6\"/><feDropShadow dx=\".8\" dy=\"1.4\" stdDeviation=\"1.1\" flood-color=\"#5a4630\" flood-opacity=\".26\"/></filter><path id=\"body\" d=\"M100 30c10 0 15 9 20 22l33 108c5 18-3 28-19 29H66c-16-1-24-11-19-29l33-108c5-13 10-22 20-22z\"/>";
const wrap=(inner,vb)=>"data:image/svg+xml;charset=utf-8,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="'+vb+'"><defs>'+DEFS.replace(/href="#/g,'xlink:href="#')+'</defs>'+inner.replace(/ href="#/g,' xlink:href="#')+"</svg>");
const inner=s=>s.replace(/^<svg[^>]*>/,"").replace(/<\/svg>\s*$/,"");
const cache={};
window.PC={
  pose(name){const k="p:"+name;if(cache[k])return cache[k];const p=POSES.find(x=>x[0]===name)||POSES[0];return cache[k]=wrap(inner(char({...p[2],w:200})),"-14 -6 228 244")},
  sticker(name){const k="s:"+name;if(cache[k])return cache[k];const s=ST.find(x=>x[0]===name)||ST[0];return cache[k]=wrap(inner(sticker(s,100,"tornS")),"-8 -8 116 116")},
  poses:POSES.map(p=>p[0]),stickers:ST.map(s=>s[0])};
})();
