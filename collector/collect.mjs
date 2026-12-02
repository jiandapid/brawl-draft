// Ranked stats collector.
// Pulls ranked battles from the official Brawl Stars API and sends them to Supabase,
// sorted into Mythic / Legendary / Masters by the players' rank.
//
// Env vars:
//   BS_API_KEY    Supercell API key (developer.brawlstars.com)
//   BS_API_BASE   default https://bsproxy.royaleapi.dev/v1 (key must allow IP 45.79.218.79)
//                 use https://api.brawlstars.com/v1 if the key allows your own IP
//   INGEST_KEY    secret that lets this script write to Supabase
//   SUPABASE_URL, SUPABASE_ANON_KEY  (defaults below are the public project values)
//   MAX_PLAYERS   players to crawl per run (default 1200)
//
// Node 18+; no dependencies.

const API = process.env.BS_API_BASE || 'https://bsproxy.royaleapi.dev/v1';
const KEY = process.env.BS_API_KEY;
const INGEST = process.env.INGEST_KEY;
const SB_URL = process.env.SUPABASE_URL || 'https://vqeawerdldxtdzjlzkmn.supabase.co';
const SB_ANON = process.env.SUPABASE_ANON_KEY || 'sb_publishable_Ljk7D4vYS9DN7sM50W1LOg_JPJfzi8R';
const MAX_PLAYERS = +(process.env.MAX_PLAYERS || 1200);
const CONCURRENCY = 6;

if (!KEY || !INGEST) {
  console.error('Missing BS_API_KEY or INGEST_KEY');
  process.exit(1);
}

// Ranked rank numbers (the "trophies" value on a brawler in a soloRanked battle):
// 1-3 Bronze, 4-6 Silver, 7-9 Gold, 10-12 Diamond, 13-15 Mythic, 16-18 Legendary, 19-21 Masters, 22 Pro
const bracketFor = r => (r >= 19 ? 'masters' : r >= 16 ? 'legendary' : r >= 13 ? 'mythic' : null);

// API names are upper case ("EL PRIMO"); map them to the names stored in Supabase.
let NAME_MAP = new Map();
const norm = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

async function sb(fn, body) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SB_ANON, Authorization: `Bearer ${SB_ANON}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${await r.text()}`);
  return r.json();
}

async function loadNames() {
  const r = await fetch(`${SB_URL}/rest/v1/brawlers?select=name`, {
    headers: { apikey: SB_ANON, Authorization: `Bearer ${SB_ANON}` },
  });
  const rows = await r.json();
  NAME_MAP = new Map(rows.map(x => [norm(x.name), x.name]));
}
const nameOf = apiName => NAME_MAP.get(norm(apiName)) || apiName.replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase());

let calls = 0;
async function bs(path) {
  for (let attempt = 0; attempt < 4; attempt++) {
    calls++;
    const r = await fetch(API + path, { headers: { Authorization: `Bearer ${KEY}` } });
    if (r.status === 429 || r.status >= 500) { await sleep(1500 * (attempt + 1)); continue; }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`BS API ${r.status} on ${path}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
  }
  return null;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const enc = tag => encodeURIComponent(tag.startsWith('#') ? tag : '#' + tag);

function parseBattle(item, ownerTag) {
  const bt = item.battle;
  if (!bt || bt.type !== 'soloRanked' || !Array.isArray(bt.teams) || bt.teams.length !== 2) return null;
  if (!item.event || !item.event.map) return null;
  if (bt.result !== 'victory' && bt.result !== 'defeat') return null;
  const [A, B] = bt.teams;
  if (A.length !== 3 || B.length !== 3) return null;
  const ranks = [...A, ...B].map(p => p.brawler?.trophies).filter(n => Number.isFinite(n) && n >= 1 && n <= 22);
  if (ranks.length < 6) return null;
  const avg = ranks.reduce((s, n) => s + n, 0) / ranks.length;
  const bracket = bracketFor(Math.floor(avg));
  const ownerInA = A.some(p => p.tag === ownerTag);
  const ownerWon = bt.result === 'victory';
  const winner = ownerInA === ownerWon ? 'a' : 'b';
  // Same game is seen from up to 6 players' logs; key it on time + map + all tags.
  const tags = [...A, ...B].map(p => p.tag).sort().join(',');
  const key = `${item.battleTime}|${item.event.map}|${tags}`;
  const players = [...A, ...B].map(p => ({ tag: p.tag, rank: p.brawler.trophies }));
  if (!bracket) return { players };
  return {
    battle: {
      key, time: toIso(item.battleTime), bracket, map: item.event.map, mode: item.event.mode || bt.mode,
      a: A.map(p => nameOf(p.brawler.name)), b: B.map(p => nameOf(p.brawler.name)),
      winner, avg_rank: Math.round(avg * 10) / 10,
    },
    players,
  };
}
// "20261202T183512.000Z" -> ISO
const toIso = s => s.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, '$1-$2-$3T$4:$5:$6');

async function seedFromRankings() {
  const seen = new Set(), players = [];
  for (const country of ['global', 'US', 'BR', 'DE', 'FR', 'KR', 'JP', 'MX', 'ES', 'TR']) {
    const res = await bs(`/rankings/${country}/players?limit=200`);
    for (const p of res?.items || []) if (!seen.has(p.tag)) { seen.add(p.tag); players.push({ tag: p.tag, rank: null }); }
  }
  console.log(`Seeding ${players.length} players from trophy rankings`);
  await sb('ingest_battles', { p_key: INGEST, p_battles: [], p_players: players });
}

async function main() {
  await loadNames();
  let queue = await sb('next_players', { p_key: INGEST, p_limit: MAX_PLAYERS });
  if (queue.length < 50) {
    await seedFromRankings();
    queue = queue.concat(await sb('next_players', { p_key: INGEST, p_limit: MAX_PLAYERS - queue.length }));
  }
  console.log(`Crawling ${queue.length} players via ${API}`);

  let battles = new Map(), players = new Map(), done = 0, ranked = 0;
  const flush = async () => {
    if (!battles.size && !players.size) return;
    const bs_ = [...battles.values()], ps = [...players.values()];
    battles = new Map(); players = new Map();
    for (let i = 0; i < Math.max(bs_.length, 1); i += 200) {
      await sb('ingest_battles', { p_key: INGEST, p_battles: bs_.slice(i, i + 200), p_players: i === 0 ? ps : [] });
    }
  };

  let idx = 0;
  async function worker() {
    while (idx < queue.length) {
      const tag = queue[idx++];
      const log = await bs(`/players/${enc(tag)}/battlelog`).catch(e => { console.warn(e.message); return null; });
      for (const item of log?.items || []) {
        const parsed = parseBattle(item, tag);
        if (!parsed) continue;
        for (const p of parsed.players) {
          const prev = players.get(p.tag);
          if (!prev || (p.rank || 0) > (prev.rank || 0)) players.set(p.tag, p);
        }
        if (parsed.battle) { battles.set(parsed.battle.key, parsed.battle); ranked++; }
      }
      if (++done % 50 === 0) { await flush(); console.log(`${done}/${queue.length} players, ${ranked} Mythic+ games seen`); }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  await flush();
  console.log(`Done: ${done} players, ${ranked} Mythic+ games seen, ${calls} API calls`);
}

main().catch(e => { console.error(e); process.exit(1); });
