// Prints SQL that (re)seeds brawlers, maps and counters from js/data.js.
// Usage: node scripts/seed.mjs > seed.sql, then run it in the Supabase SQL editor.
import { BRAWLERS, MAPS, OTHER_MAPS, COUNTERS } from '../js/data.js';

const q = s => `'${String(s).replace(/'/g, "''")}'`;
const arr = a => `array[${a.map(q).join(',')}]::text[]`;

const names = new Set(BRAWLERS.map(b => b[0]));
for (const [a, b] of COUNTERS) {
  if (!names.has(a) || !names.has(b)) throw new Error(`Unknown brawler in counters: ${a} / ${b}`);
}

console.log('begin;');
console.log('insert into public.brawlers (name,class,range,tags) values');
console.log(BRAWLERS.map(([n, c, r, t]) => `(${q(n)},${q(c)},${q(r)},${arr(t)})`).join(',\n'));
console.log('on conflict (name) do update set class=excluded.class, range=excluded.range, tags=excluded.tags;');
console.log('update public.maps set in_ranked=false;');
console.log('insert into public.maps (name,mode,openness,in_ranked) values');
console.log(MAPS.map(([n, m, o]) => `(${q(n)},${q(m)},${o},true)`).join(',\n'));
console.log('on conflict (name) do update set mode=excluded.mode, openness=excluded.openness, in_ranked=true;');
console.log('insert into public.maps (name,mode,openness,in_ranked) values');
console.log(OTHER_MAPS.map(([n, m, o]) => `(${q(n)},${q(m)},${o},false)`).join(',\n'));
console.log('on conflict (name) do nothing;');
console.log('insert into public.counters (brawler,beats,weight) values');
console.log(COUNTERS.map(([a, b, w]) => `(${q(a)},${q(b)},${w})`).join(',\n'));
console.log('on conflict (brawler,beats) do update set weight=excluded.weight;');
console.log('commit;');
