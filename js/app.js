import { Engine, BRACKETS, pickOrder } from './engine.js?v=11';
import { loadGameData, statsFor, dataStatus, saveDraft, loadDraft, recentDrafts, clearStatsCache } from './store.js?v=11';
import { CLASSES, MAP_NOTES } from './data.js?v=11';
import { initials, tileStyle, glyphSvg, modeSvg, modeHue } from './icons.js?v=11';

const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const tile = (name, cls, mini = false) => {
  const t = el('div', { class: mini ? 'tile-mini' : 'tile', 'data-cls': cls, style: tileStyle(name, cls), title: `${name} · ${cls}` });
  t.innerHTML = glyphSvg(cls);
  t.append(el('span', { class: 'ini' }, initials(name)));
  return t;
};
const other = t => (t === 'blue' ? 'red' : 'blue');
const pct = x => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`;

let engine, game;
const S = {
  meta: null, // null = current meta
  bracket: localStorage.getItem('dl.bracket') || 'mythic',
  mode: null, map: null,
  first: 'blue', side: localStorage.getItem('dl.side') || 'blue',
  bans: { blue: [], red: [] }, picks: { blue: [], red: [] },
  phase: 'ban', history: [],
  search: '', cls: 'All',
  view: 'draft',
};
let renderToken = 0;
// The selected meta and the one before it (used as a starting point for a new meta).
const metaIds = () => {
  const list = game.metas || [];
  const i = Math.max(0, list.findIndex(m => m.id === S.meta));
  return [list[i]?.id ?? null, list[i + 1]?.id ?? null];
};
const getStats = names => { const [m, prev] = metaIds(); return statsFor(m, prev, S.bracket, S.map, names); };
const metaLabel = () => { const list = game.metas || []; const m = list.find(x => x.id === metaIds()[0]); if (!m) return ''; return m === list[0] ? 'current meta' : `meta “${m.name}”`; };

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2200);
}

const order = () => pickOrder(S.first);
const pickIndex = () => S.picks.blue.length + S.picks.red.length;
const curTeam = () => {
  if (S.phase === 'ban') {
    // In-game bans are blind and simultaneous; here we fill your team first, then theirs.
    if (S.bans[S.side].length < 3) return S.side;
    if (S.bans[other(S.side)].length < 3) return other(S.side);
    return null;
  }
  return pickIndex() < 6 ? order()[pickIndex()] : null;
};
const unavailable = () => new Set([...S.bans.blue, ...S.bans.red, ...S.picks.blue, ...S.picks.red]);
const mapObj = () => game.maps.find(m => m.name === S.map);

function choose(name) {
  const t = curTeam(); if (!t || unavailable().has(name)) return;
  if (S.phase === 'ban') {
    S.bans[t].push(name); S.history.push(['ban', t]);
    if (S.bans.blue.length === 3 && S.bans.red.length === 3) S.phase = 'pick';
  } else {
    S.picks[t].push(name); S.history.push(['pick', t]);
  }
  render();
}
function undo() {
  const h = S.history.pop(); if (!h) return;
  const [kind, t] = h;
  (kind === 'ban' ? S.bans : S.picks)[t].pop();
  if (kind === 'ban') S.phase = 'ban';
  render();
}
function reset() {
  S.bans = { blue: [], red: [] }; S.picks = { blue: [], red: [] }; S.history = []; S.phase = 'ban';
  history.replaceState(null, '', location.pathname);
  render();
}

// ---------- setup bar ----------
function renderSetup() {
  const ms = $('#meta'); const list = game.metas || [];
  ms.closest('.field').classList.toggle('hidden', !list.length);
  ms.replaceChildren(...list.map((m, i) => el('option', { value: m.id, selected: m.id === metaIds()[0] },
    `${i === 0 ? 'Current: ' : ''}${m.name} (from ${new Date(m.starts_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })})`)));
  const br = $('#bracket'); br.replaceChildren(...BRACKETS.map(b =>
    el('button', { class: S.bracket === b.id ? 'on' : '', onclick: () => { S.bracket = b.id; localStorage.setItem('dl.bracket', b.id); render(); } }, b.label)));
  const modes = [...new Set(game.maps.map(m => m.mode))];
  $('#modes').replaceChildren(...modes.map(m =>
    el('button', { class: S.mode === m ? 'on' : '', onclick: () => { S.mode = m; S.map = (game.maps.find(x => x.mode === m && x.in_ranked) || game.maps.find(x => x.mode === m)).name; render(); } }, m)));
  const sel = $('#map');
  sel.replaceChildren(...game.maps.filter(m => m.mode === S.mode).map(m => el('option', { value: m.name, selected: m.name === S.map }, m.name)));
  for (const b of $('#first').querySelectorAll('[data-v]')) b.classList.toggle('on', b.dataset.v === S.first);
  for (const b of $('#side').querySelectorAll('[data-v]')) b.classList.toggle('on', b.dataset.v === S.side);
}

// ---------- team panels ----------
function renderTeam(t) {
  const box = $(`#team-${t}`);
  const now = curTeam();
  const ord = order();
  const pickNums = ord.map((x, i) => (x === t ? i + 1 : null)).filter(Boolean);
  const bans = [0, 1, 2].map(i => {
    const n = S.bans[t][i]; const b = n && engine.byName.get(n);
    const active = S.phase === 'ban' && now === t && i === S.bans[t].length;
    return el('div', { class: `slot ban ${n ? 'filled' : ''} ${active ? 'active' : ''}` }, n ? [tile(n, b.class, true), el('span', { class: 'nm' }, n)] : 'Ban');
  });
  const picks = [0, 1, 2].map(i => {
    const n = S.picks[t][i]; const b = n && engine.byName.get(n);
    const active = S.phase === 'pick' && now === t && i === S.picks[t].length;
    return el('div', { class: `slot ${n ? 'filled' : ''} ${active ? 'active' : ''}` },
      n ? [tile(n, b.class, true), el('div', {}, el('div', { class: 'nm' }, n), el('div', { class: 'hint' }, b.class))] : (active ? 'Picking…' : `Pick ${i + 1}`),
      el('span', { class: 'order' }, `#${pickNums[i]}`));
  });
  box.replaceChildren(
    el('h3', {}, t === 'blue' ? 'Blue' : 'Red', S.side === t ? el('span', { class: 'you' }, 'YOU') : null),
    el('div', { class: 'hint' }, S.first === t ? 'First pick' : 'Second pick'),
    el('div', { class: 'sub' }, 'Bans'), el('div', { class: 'bans' }, bans),
    el('div', { class: 'sub' }, 'Picks'), el('div', { class: 'picks' }, picks),
  );
}

function renderTurn() {
  const t = curTeam();
  const steps = order().map((x, i) => el('i', { class: `${x} ${i < pickIndex() ? 'done' : ''} ${S.phase === 'pick' && i === pickIndex() ? 'now' : ''}` }));
  let who, what;
  if (!t) { who = el('span', { class: 'who' }, 'Draft complete'); what = ''; }
  else if (S.phase === 'ban') {
    who = el('span', { class: `who ${t}` }, `${t === 'blue' ? 'Blue' : 'Red'} bans`);
    what = t === S.side ? `Your team's ban ${S.bans[t].length + 1} of 3` : `Enter the enemy's bans (${S.bans[t].length + 1} of 3) once revealed`;
  } else {
    const n = order().slice(0, pickIndex() + 1).filter(x => x === t).length;
    const take = pickIndex() === 0 || pickIndex() === 5 ? 1 : 2;
    who = el('span', { class: `who ${t}` }, `${t === 'blue' ? 'Blue' : 'Red'} picks`);
    what = `Pick ${pickIndex() + 1} of 6 · ${take === 2 ? 'double pick' : 'single pick'} · ${t === S.side ? 'your team' : 'enemy'} (their ${n}${['st', 'nd', 'rd'][n - 1]})`;
  }
  $('#turn').replaceChildren(who, el('span', { class: 'hint' }, what), el('div', { class: 'steps' }, steps));
  $('#skip-bans').classList.toggle('hidden', S.phase !== 'ban');
}

// ---------- suggestions ----------
function drawSuggestions(stats) {
  const list = $('#suggestions');
  const t = curTeam();
  const map = mapObj();
  $('.suggest').classList.toggle('hidden', !t);
  if (!t) { list.replaceChildren(); return; }
  engine.setStats(stats);
  const allies = S.picks[t], enemies = S.picks[other(t)];
  let rows, title;
  if (S.phase === 'ban') {
    // Never suggests anything already banned or picked.
    rows = engine.suggestBans({ map, unavailable: unavailable() });
    title = t === S.side ? 'Recommended bans' : 'Likely enemy bans';
  } else {
    rows = engine.suggest({
      map, allies, enemies, unavailable: unavailable(),
      isFirstPick: pickIndex() === 0, isLastPick: pickIndex() === 5,
    });
    title = t === S.side ? 'Recommended picks' : 'Likely enemy picks';
  }
  const games = stats?.mapBattles || 0;
  const label = BRACKETS.find(b => b.id === S.bracket).label;
  $('#suggest-title').textContent = title;
  $('#suggest-hint').textContent = stats === undefined ? `${label} · ${S.map} · loading ranked stats…`
    : games ? `${label} · ${S.map} · ${games.toLocaleString()} ranked games this meta`
    : mapObj()?.in_ranked ? `${label} · ${S.map} · no ranked games collected yet, using rule-based estimates`
    : `${S.map} isn't in the ranked pool right now, so these are rule-based estimates`;

  list.replaceChildren(...rows.slice(0, 9).map((r, i) => el('li', {},
    el('button', { class: 'sugg', onclick: () => choose(r.name) },
      el('span', { class: 'rank' }, i + 1),
      tile(r.name, r.cls, true),
      el('div', { class: 'body' },
        el('div', { class: 'nm' }, r.name, el('span', { class: `sc ${r.score < 0 ? 'neg' : ''}` }, pct(r.score))),
        el('div', { class: 'why' }, r.reasons.length ? r.reasons.map((x, j) => el('span', { class: x.startsWith('⚠') ? 'warn' : '' }, (j ? ' · ' : '') + x)) : r.cls),
        r.games ? el('div', { class: 'meta' }, `${r.games.toLocaleString()} games · ${(r.pickRate * 100).toFixed(0)}% pick rate`) : null,
      )))));
}

async function renderSuggestions() {
  const token = ++renderToken;
  // Draw straight away with whatever stats we already have, then refine.
  const cached = lastStats.key === statsKey() ? lastStats.value : undefined;
  drawSuggestions(cached); renderMapCard(cached);
  const names = [...new Set([...S.picks.blue, ...S.picks.red])];
  const stats = await getStats(names);
  if (token !== renderToken) return;
  lastStats = { key: statsKey(), value: stats };
  drawSuggestions(stats); renderMapCard(stats);
}
let lastStats = { key: null, value: undefined };
const statsKey = () => `${S.meta}|${S.bracket}|${S.map}|${[...S.picks.blue, ...S.picks.red].join(',')}`;

// ---------- map card ----------
const LAYOUT = ['Closed', 'Mixed', 'Open'];
const mapUrl = name => `https://www.brawlbetter.com/maps/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
const PLURAL = { 'Damage Dealer': 'Damage Dealers', Tank: 'Tanks', Assassin: 'Assassins', Marksman: 'Marksmen', Artillery: 'Throwers', Controller: 'Controllers', Support: 'Supports' };
// Plain-words summary of what gets picked and what wins on this map, from ranked games.
function mapReadout(stats) {
  if (!stats || !stats.mapBattles) return null;
  const by = {};
  let slots = 0;
  for (const [n, v] of stats.map) {
    const b = engine.byName.get(n); if (!b) continue;
    const c = by[b.class] || (by[b.class] = { games: 0, wins: 0 });
    c.games += v.games; c.wins += v.wins; slots += v.games;
  }
  if (slots < 120) return 'Not enough games yet to say what works here (needs 20+).';
  const rows = Object.entries(by).map(([cls, v]) => ({ cls, share: v.games / slots, wr: (v.wins + 10) / (v.games + 20) }));
  const popular = rows.filter(r => r.share >= .12).sort((a, b) => b.share - a.share).slice(0, 2);
  const winners = rows.filter(r => r.games !== 0 && r.share >= .05).sort((a, b) => b.wr - a.wr);
  const rare = rows.filter(r => r.share < .04).map(r => PLURAL[r.cls]);
  const parts = [];
  if (popular.length) parts.push(`Mostly ${popular.map(r => `${PLURAL[r.cls]} (${Math.round(r.share * 100)}% of picks)`).join(' and ')}.`);
  if (winners[0] && winners[0].wr > .515) parts.push(`${PLURAL[winners[0].cls]} win the most (${(winners[0].wr * 100).toFixed(0)}%).`);
  const loser = winners[winners.length - 1];
  if (loser && loser.wr < .485) parts.push(`${PLURAL[loser.cls]} struggle (${(loser.wr * 100).toFixed(0)}%).`);
  if (rare.length) parts.push(`Rarely seen: ${rare.join(', ')}.`);
  return parts.join(' ');
}
const LAYOUT_TIP = ['Lots of walls and bushes: short range and throwers do well', 'Mix of cover and open lanes', 'Long sight lines: long range does well'];
function renderMapCard(stats) {
  const map = mapObj(); if (!map) return;
  const card = $('#mapcard');
  card.style.setProperty('--mh', modeHue(map.mode));
  const emblem = el('div', { class: 'mc-emblem' }); emblem.innerHTML = modeSvg(map.mode);
  const meter = el('div', { class: 'mc-meter', title: LAYOUT_TIP[map.openness] },
    [0, 1, 2].map(i => el('i', { class: i <= map.openness ? 'on' : '' })), el('span', {}, `${LAYOUT[map.openness]} layout`));
  let top = null;
  if (stats && stats.mapBattles) {
    engine.setStats(stats);
    const best = [...stats.map.entries()].filter(([n]) => engine.byName.has(n))
      .map(([n, v]) => ({ n, wr: engine.dataMap(n).wr, g: v.games })).filter(x => x.g >= 3)
      .sort((a, b) => b.wr - a.wr).slice(0, 3);
    if (best.length) top = el('div', { class: 'mc-top' }, el('span', { class: 'hint' }, 'Top here'),
      best.map(b => { const br = engine.byName.get(b.n); const t = tile(b.n, br.class, true); t.title = `${b.n} · ${(b.wr * 100).toFixed(1)}% adjusted win rate`; return t; }));
  }
  const label = BRACKETS.find(b => b.id === S.bracket).label;
  const readout = mapReadout(stats);
  card.replaceChildren(...[emblem,
    el('div', { class: 'mc-body' },
      el('div', { class: 'mc-mode' }, map.mode),
      el('div', { class: 'mc-name' }, map.name,
        el('a', { class: 'mc-view', href: mapUrl(map.name), target: '_blank', rel: 'noopener' }, 'View map ↗')),
      meter,
      MAP_NOTES[map.name] ? el('div', { class: 'mc-read' }, el('b', {}, 'Layout: '), MAP_NOTES[map.name].text, el('span', { class: 'hint' }, ` (${MAP_NOTES[map.name].src})`)) : null,
      readout ? el('div', { class: 'mc-read' }, el('b', {}, 'What wins: '), readout) : null,
      el('div', { class: 'hint' }, stats === undefined ? 'Loading ranked stats…'
        : stats?.mapBattles ? `${stats.mapBattles.toLocaleString()} ${label} games on this map` : `No ${label} games on this map yet`)),
    top].filter(Boolean));
}

// ---------- pool ----------
function renderPool() {
  $('#classes').replaceChildren(...['All', ...CLASSES].map(c =>
    el('button', { class: S.cls === c ? 'on' : '', onclick: () => { S.cls = c; renderPool(); } }, c === 'Damage Dealer' ? 'Damage' : c)));
  const used = unavailable();
  const q = S.search.trim().toLowerCase();
  const done = !curTeam();
  $('#grid').replaceChildren(...engine.brawlers
    .filter(b => (S.cls === 'All' || b.class === S.cls) && (!q || b.name.toLowerCase().includes(q)))
    .map(b => el('button', { class: 'cell', disabled: used.has(b.name) || done, title: `${b.name} · ${b.class}`, onclick: () => choose(b.name) },
      tile(b.name, b.class), el('span', { class: 'label' }, b.name))));
}

// ---------- summary ----------
async function renderSummary() {
  const box = $('#summary');
  if (pickIndex() < 6) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const stats = await getStats([...S.picks.blue, ...S.picks.red]);
  engine.setStats(stats);
  const p = engine.evaluate(mapObj(), S.picks.blue, S.picks.red);
  const notes = [];
  for (const t of ['blue', 'red']) {
    const team = S.picks[t].map(n => engine.byName.get(n));
    const foe = S.picks[other(t)].map(n => engine.byName.get(n));
    const T = t === 'blue' ? 'Blue' : 'Red';
    if (foe.some(e => e.class === 'Tank') && !team.some(b => b.tags.includes('shred'))) notes.push(`${T} has no dedicated tank answer.`);
    if (foe.filter(e => e.tags.includes('lob')).length && !team.some(b => b.tags.includes('wall'))) notes.push(`${T} can't break walls against the throwers.`);
    if (!team.some(b => b.range === 'long') && mapObj().openness === 2) notes.push(`${T} has no long range on an open map.`);
  }
  const title = el('input', { placeholder: 'Name this draft (optional)', maxlength: 80 });
  const out = el('div');
  const save = el('button', { class: 'primary', onclick: async () => {
    save.disabled = true; save.textContent = 'Saving…';
    try {
      const id = await saveDraft({
        title: title.value.trim() || null, map_name: S.map, bracket: S.bracket, first_pick: S.first, meta_id: metaIds()[0],
        blue_bans: S.bans.blue, red_bans: S.bans.red, blue_picks: S.picks.blue, red_picks: S.picks.red,
      });
      const url = `${location.origin}${location.pathname}?d=${id}`;
      history.replaceState(null, '', `?d=${id}`);
      out.replaceChildren(el('div', { class: 'share' }, url),
        el('button', { class: 'ghost', onclick: () => navigator.clipboard.writeText(url).then(() => toast('Link copied')) }, 'Copy link'));
      save.textContent = 'Saved ✓';
    } catch (e) { console.error(e); save.disabled = false; save.textContent = 'Save & share'; toast('Could not save, try again'); }
  } }, 'Save & share');
  box.replaceChildren(
    el('h2', {}, 'Draft result'),
    el('div', { class: 'winbar' },
      el('div', { class: 'bar' }, el('span', { style: `width:${(p * 100).toFixed(0)}%` })),
      el('div', { class: 'lbl' }, el('span', {}, `Blue ${(p * 100).toFixed(0)}%`), el('span', {}, `Red ${(100 - p * 100).toFixed(0)}%`))),
    notes.length ? el('ul', { class: 'notes' }, notes.map(n => el('li', {}, n))) : el('div', { class: 'hint' }, 'Both comps cover the basics.'),
    el('div', { class: 'row' }, title, save), out,
  );
}

// ---------- tier list ----------
async function renderTiers() {
  const map = mapObj();
  const stats = await getStats([]);
  engine.setStats(stats);
  const rows = engine.tierList(map);
  const label = BRACKETS.find(b => b.id === S.bracket).label;
  $('#tiers-title').textContent = `${S.map} · ${map.mode} · ${label} · ${metaLabel()}`;
  $('#tiers-hint').textContent = stats?.mapBattles
    ? `From ${stats.mapBattles.toLocaleString()} ${label} ranked games on this map. Win rates are adjusted for small samples.`
    : map.in_ranked ? 'No ranked games collected for this map and rank yet, so this ranking is rule-based. It fills in automatically as the collector runs.'
    : 'This map isn\'t in the ranked pool right now, so this ranking is rule-based. If it rotates into ranked, real stats will appear automatically.';
  const cut = [.06, .2, .45, .75, 1].map(f => Math.ceil(rows.length * f));
  const tiers = ['S', 'A', 'B', 'C', 'D'];
  let start = 0;
  $('#tiers').replaceChildren(...tiers.map((t, i) => {
    const part = rows.slice(start, cut[i]); start = cut[i];
    return el('div', { class: `tier ${t}` }, el('div', { class: 't' }, t),
      el('div', { class: 'list' }, part.map(r => el('div', { class: 'item', title: r.reasons.join(' · ') },
        tile(r.name, r.cls, true), el('span', {}, r.name),
        r.games ? el('span', { class: 'wr' }, `${(r.rawWr * 100).toFixed(0)}% · ${r.games}g`) : null))));
  }));
}

async function renderSaved() {
  const rows = await recentDrafts();
  $('#saved').replaceChildren(...(rows.length ? rows.map(d => el('a', { href: `?d=${d.id}` },
    el('strong', {}, d.title || d.map_name),
    el('div', { class: 'hint' }, `${d.map_name} · ${d.bracket} · ${new Date(d.created_at).toLocaleString()}`),
    el('div', { class: 'vs' }, el('span', { class: 'b' }, d.blue_picks.join(', ')), ' vs ', el('span', { class: 'r' }, d.red_picks.join(', '))))) :
    [el('p', { class: 'hint' }, 'No saved drafts yet.')]));
}

async function renderStatus() {
  const rows = await dataStatus(metaIds()[0]);
  const st = $('#status');
  const total = rows.reduce((s, r) => s + Number(r.battles), 0);
  const by = Object.fromEntries(rows.map(r => [r.bracket, Number(r.battles)]));
  st.classList.toggle('ok', total > 0);
  st.title = 'Ranked games collected so far (updated every hour)';
  st.replaceChildren(el('span', { class: 'dot' }),
    total ? BRACKETS.map(b => `${b.label} ${(by[b.id] || 0).toLocaleString()}`).join(' · ') + ' games' : 'No ranked data yet');
}

function render() {
  renderSetup();
  for (const v of ['draft', 'tiers', 'saved']) $(`#view-${v}`).classList.toggle('hidden', S.view !== v);
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.view === S.view));
  if (S.view === 'draft') {
    renderTeam('blue'); renderTeam('red'); renderTurn(); renderPool();
    renderSuggestions(); renderSummary();
  } else if (S.view === 'tiers') renderTiers();
  else renderSaved();
}

async function init() {
  game = await loadGameData();
  engine = new Engine(game);
  const firstRanked = game.maps.find(m => m.in_ranked) || game.maps[0];
  S.mode = firstRanked.mode; S.map = firstRanked.name;

  const id = new URLSearchParams(location.search).get('d');
  if (id) {
    try {
      const d = await loadDraft(id);
      if (d) {
        Object.assign(S, {
          bracket: d.bracket, meta: d.meta_id ?? null, map: d.map_name, mode: game.maps.find(m => m.name === d.map_name)?.mode || S.mode,
          first: d.first_pick, bans: { blue: d.blue_bans, red: d.red_bans }, picks: { blue: d.blue_picks, red: d.red_picks },
          phase: d.blue_bans.length + d.red_bans.length === 6 ? 'pick' : 'pick',
        });
        S.history = [...d.blue_bans.map(() => ['ban', 'blue']), ...d.red_bans.map(() => ['ban', 'red'])];
        const ord = pickOrder(d.first_pick); const c = { blue: 0, red: 0 };
        for (const t of ord) if (c[t] < S.picks[t].length) { c[t]++; S.history.push(['pick', t]); }
        if (d.title) document.title = `${d.title} · DraftLab`;
      } else toast('Draft not found');
    } catch { toast('Could not load that draft'); }
  }

  $('#map').addEventListener('change', e => { S.map = e.target.value; render(); });
  $('#meta').addEventListener('change', e => { const id = +e.target.value; S.meta = id === game.metas?.[0]?.id ? null : id; lastStats = { key: null, value: undefined }; render(); renderStatus(); });
  $('#first').addEventListener('click', e => {
    if (e.target.id === 'coin') { S.first = Math.random() < .5 ? 'blue' : 'red'; toast(`${S.first === 'blue' ? 'Blue' : 'Red'} picks first`); }
    else if (e.target.dataset.v) S.first = e.target.dataset.v;
    else return;
    if (pickIndex()) { S.picks = { blue: [], red: [] }; S.history = S.history.filter(h => h[0] === 'ban'); }
    render();
  });
  $('#side').addEventListener('click', e => { if (!e.target.dataset.v) return; S.side = e.target.dataset.v; localStorage.setItem('dl.side', S.side); render(); });
  $('#search').addEventListener('input', e => { S.search = e.target.value; renderPool(); });
  $('#search').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const first = [...$('#grid').querySelectorAll('.cell:not(:disabled)')][0];
    if (first) { first.click(); e.target.value = ''; S.search = ''; renderPool(); }
  });
  $('#undo').addEventListener('click', undo);
  $('#reset').addEventListener('click', reset);
  $('#skip-bans').addEventListener('click', () => { S.phase = 'pick'; render(); });
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { S.view = b.dataset.view; render(); }));
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); } });

  render();
  renderStatus();

  // Keep stats fresh without reloading: the collector adds games every hour.
  let lastRefresh = Date.now();
  const refresh = () => {
    lastRefresh = Date.now();
    clearStatsCache(); lastStats = { key: null, value: undefined };
    renderStatus();
    if (S.view === 'draft') { renderSuggestions(); if (pickIndex() === 6) renderSummary(); }
    else if (S.view === 'tiers') renderTiers();
  };
  setInterval(refresh, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastRefresh > 2 * 60 * 1000) refresh();
  });
}

init();
