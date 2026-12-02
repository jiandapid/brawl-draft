// Original tile icons: a class symbol + initials, coloured per brawler.
// (No game artwork is used.)

const GLYPHS = {
  'Damage Dealer': '<path d="M12 1l2.4 6.2L21 6l-4.2 5.2L22 15l-6.6.6L14 22l-2-6-2 6-1.4-6.4L2 15l5.2-3.8L3 6l6.6 1.2z"/>',
  'Tank': '<path d="M12 1.5l9 3.2v6.6c0 5.4-3.8 9.8-9 11.2-5.2-1.4-9-5.8-9-11.2V4.7z"/>',
  'Assassin': '<path d="M12 1l2.6 11.5h-5.2z"/><path d="M6.5 13.2h11v2.3h-11z"/><path d="M10.8 15.5h2.4v5h-2.4z"/><circle cx="12" cy="21.6" r="1.6"/>',
  'Marksman': '<path fill-rule="evenodd" d="M12 3a9 9 0 110 18 9 9 0 010-18zm0 3a6 6 0 100 12 6 6 0 000-12z"/><path d="M11 0h2v7h-2zM11 17h2v7h-2zM0 11h7v2H0zM17 11h7v2h-7z"/><circle cx="12" cy="12" r="1.8"/>',
  'Artillery': '<circle cx="10.5" cy="14" r="7.5"/><path d="M15 6.5l2.2-2.2 2.4 2.4-2.2 2.2z"/><path d="M18.6 3.2l1.4-1.4 1 1-1.4 1.4zM21 5.2l1.8-.6.4 1.2-1.8.6z"/>',
  'Controller': '<path fill-rule="evenodd" d="M12 2a10 10 0 110 20 10 10 0 010-20zm0 2.6a7.4 7.4 0 100 14.8 7.4 7.4 0 000-14.8z"/><path fill-rule="evenodd" d="M12 7a5 5 0 110 10 5 5 0 010-10zm0 2.4a2.6 2.6 0 100 5.2 2.6 2.6 0 000-5.2z"/>',
  'Support': '<path d="M9.5 2h5v7.5H22v5h-7.5V22h-5v-7.5H2v-5h7.5z"/>',
};

// [hue, saturation] per class
const BASE = {
  'Damage Dealer': [24, 85], 'Tank': [28, 45], 'Assassin': [272, 62], 'Marksman': [190, 65],
  'Artillery': [44, 80], 'Controller': [328, 68], 'Support': [150, 55],
};

const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

export function initials(n) {
  const words = n.replace(/[^A-Za-z0-9 &.-]/g, '').split(/[\s-]+/).filter(w => w && w !== '&');
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return n.slice(0, 2).replace(/^./, c => c.toUpperCase());
}

export function tileStyle(name, cls) {
  const [h0, s] = BASE[cls] || [230, 20];
  const x = hash(name);
  const h = (h0 + ((x % 31) - 15) + 360) % 360;
  const l = 46 + ((x >> 5) % 11) - 5;
  return `--h:${h};--s:${s}%;--l:${l}%`;
}

export function glyphSvg(cls) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[cls] || ''}</svg>`;
}

// Original mode symbols for the map card
const MODE_GLYPHS = {
  'Gem Grab': '<path d="M7 3h10l5 6-10 13L2 9z"/>',
  'Brawl Ball': '<path fill-rule="evenodd" d="M12 2a10 10 0 110 20 10 10 0 010-20zm0 5.2l-3.6 2.6 1.4 4.2h4.4l1.4-4.2z"/>',
  'Heist': '<path fill-rule="evenodd" d="M4 3h16a2 2 0 012 2v13a2 2 0 01-2 2h-1v2h-3v-2H8v2H5v-2H4a2 2 0 01-2-2V5a2 2 0 012-2zm8 4a4.5 4.5 0 100 9 4.5 4.5 0 000-9zm0 2.5a2 2 0 110 4 2 2 0 010-4z"/>',
  'Bounty': '<path d="M12 1.5l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.6l-6.4 3.5L7 14l-5.3-5 7.2-.9z"/>',
  'Hot Zone': '<path fill-rule="evenodd" d="M12 2a10 10 0 110 20 10 10 0 010-20zm0 3a7 7 0 100 14 7 7 0 000-14zm0 3a4 4 0 110 8 4 4 0 010-8z"/>',
  'Knockout': '<path d="M13.5 1L4 13.5h6.5L9 23l11-13.5h-6.8z"/>',
};
const MODE_HUE = { 'Gem Grab': 280, 'Brawl Ball': 210, 'Heist': 330, 'Bounty': 45, 'Hot Zone': 8, 'Knockout': 25 };
export function modeSvg(mode) { return `<svg viewBox="0 0 24 24" aria-hidden="true">${MODE_GLYPHS[mode] || ''}</svg>`; }
export function modeHue(mode) { return MODE_HUE[mode] ?? 230; }
