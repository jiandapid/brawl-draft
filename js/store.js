// Supabase access. The publishable key is safe to ship in the browser:
// row-level security only allows reading game data/stats and saving drafts.
import { BRAWLERS, MAPS, OTHER_MAPS, COUNTERS } from './data.js?v=4';

export const SUPABASE_URL = 'https://vqeawerdldxtdzjlzkmn.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_Ljk7D4vYS9DN7sM50W1LOg_JPJfzi8R';
// Loaded lazily so the app still works (with bundled data) if the CDN is blocked.
let client = null;
async function db() {
  if (!client) {
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('Supabase client load timed out')), 8000));
    const { createClient } = await Promise.race([import('https://esm.sh/@supabase/supabase-js@2.49.1'), timeout]);
    client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  }
  return client;
}

async function all(query) {
  // PostgREST returns at most 1000 rows per request, so page through.
  const sb = await db();
  const out = []; let from = 0;
  for (;;) {
    const { data, error } = await query(sb).range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
    from += 1000;
  }
}

export async function loadGameData() {
  try {
    const [brawlers, maps, counters] = await Promise.all([
      all(sb => sb.from('brawlers').select('name,class,range,tags').order('name')),
      all(sb => sb.from('maps').select('name,mode,openness,in_ranked').order('mode').order('in_ranked', { ascending: false }).order('name')),
      all(sb => sb.from('counters').select('brawler,beats,weight')),
    ]);
    if (!brawlers.length || !maps.length) throw new Error('empty');
    return { brawlers, maps, counters, live: true };
  } catch (e) {
    console.warn('Supabase unavailable, using bundled data', e);
    return {
      brawlers: BRAWLERS.map(([name, cls, range, tags]) => ({ name, class: cls, range, tags })).sort((a, b) => a.name.localeCompare(b.name)),
      maps: [...MAPS.map(([name, mode, openness]) => ({ name, mode, openness, in_ranked: true })),
             ...OTHER_MAPS.map(([name, mode, openness]) => ({ name, mode, openness, in_ranked: false }))],
      counters: COUNTERS.map(([brawler, beats, weight]) => ({ brawler, beats, weight })),
      live: false,
    };
  }
}

const bracketCache = new Map();
// Per-bracket map stats (all maps) + overall per-brawler totals.
async function bracketStats(bracket) {
  if (bracketCache.has(bracket)) return bracketCache.get(bracket);
  const p = (async () => {
    const [rows, totals] = await Promise.all([
      all(sb => sb.from('agg_map').select('map_name,brawler,games,wins').eq('bracket', bracket)),
      all(sb => sb.from('agg_map_total').select('map_name,battles').eq('bracket', bracket)),
    ]);
    const overall = new Map();
    for (const r of rows) {
      const o = overall.get(r.brawler) || { games: 0, wins: 0 };
      o.games += r.games; o.wins += r.wins; overall.set(r.brawler, o);
    }
    return { rows, totals: new Map(totals.map(t => [t.map_name, t.battles])), overall };
  })();
  bracketCache.set(bracket, p);
  p.catch(() => bracketCache.delete(bracket));
  return p;
}

const pairCache = new Map();
async function pairs(kind, bracket, names) {
  const col = kind === 'vs' ? 'enemy' : 'ally';
  const table = kind === 'vs' ? 'agg_vs' : 'agg_with';
  const out = new Map();
  const need = [];
  for (const n of names) {
    const key = `${kind}|${bracket}|${n}`;
    if (pairCache.has(key)) for (const [k, v] of pairCache.get(key)) out.set(k, v);
    else need.push(n);
  }
  if (need.length) {
    const rows = await all(sb => sb.from(table).select(`brawler,${col},games,wins`).eq('bracket', bracket).in(col, need));
    const per = new Map(need.map(n => [n, new Map()]));
    for (const r of rows) {
      const k = `${r.brawler}|${r[col]}`;
      const v = { games: r.games, wins: r.wins };
      per.get(r[col]).set(k, v); out.set(k, v);
    }
    for (const [n, m] of per) pairCache.set(`${kind}|${bracket}|${n}`, m);
  }
  return out;
}

// Everything the engine needs for one draft position.
export async function statsFor(bracket, mapName, allNames) {
  try {
    const b = await bracketStats(bracket);
    const map = new Map();
    for (const r of b.rows) if (r.map_name === mapName) map.set(r.brawler, { games: r.games, wins: r.wins });
    const [vs, withs] = await Promise.all([pairs('vs', bracket, allNames), pairs('with', bracket, allNames)]);
    return { map, mapBattles: b.totals.get(mapName) || 0, overall: b.overall, vs, with: withs };
  } catch (e) {
    console.warn('stats unavailable', e);
    return null;
  }
}

export async function dataStatus() {
  try {
    const { data, error } = await (await db()).rpc('data_status');
    if (error) return [];
    return data;
  } catch { return []; }
}

export async function saveDraft(d) {
  const { data, error } = await (await db()).from('drafts').insert(d).select('id').single();
  if (error) throw error;
  return data.id;
}

export async function loadDraft(id) {
  const { data, error } = await (await db()).from('drafts').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function recentDrafts() {
  try {
    const { data } = await (await db()).from('drafts').select('id,title,map_name,bracket,created_at,blue_picks,red_picks')
      .order('created_at', { ascending: false }).limit(12);
    return data || [];
  } catch { return []; }
}
