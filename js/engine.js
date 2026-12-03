// Draft suggestion engine.
// Blends real ranked stats (when there are enough games) with rule-based priors.
// All scores are in "win-rate points": +0.03 means roughly +3% expected win rate.

export const BRACKETS = [
  { id: 'mythic', label: 'Mythic' },
  { id: 'legendary', label: 'Legendary' },
  { id: 'masters', label: 'Masters' },
];

// Ranked order when `first` picks first: 1-2-2-1
export function pickOrder(first) {
  const other = first === 'blue' ? 'red' : 'blue';
  return [first, other, other, first, first, other];
}

const MODE_CLASS = {
  'Gem Grab':   { Controller: .02, Support: .01, Artillery: .01, 'Damage Dealer': .01, Assassin: -.01 },
  'Brawl Ball': { Tank: .02, Assassin: .02, 'Damage Dealer': .01, Controller: .01, Marksman: -.01, Artillery: -.01 },
  'Knockout':   { Marksman: .03, Controller: .02, Artillery: .01, Tank: -.02 },
  'Hot Zone':   { Controller: .03, Artillery: .02, Tank: .01, Support: .01, Marksman: -.01, Assassin: -.01 },
  'Heist':      { 'Damage Dealer': .03, Tank: .01, Assassin: .01, Support: -.01 },
  'Bounty':     { Marksman: .03, Controller: .01, Tank: -.03 },
};

// Smoothed win rate: pulls small samples toward `prior`.
const smooth = (wins, games, k, prior = 0.5) => (wins + prior * k) / (games + k);

export class Engine {
  constructor({ brawlers, maps, counters }) {
    this.brawlers = brawlers;               // [{name,class,range,tags}]
    this.byName = new Map(brawlers.map(b => [b.name, b]));
    this.maps = maps;
    this.counters = new Map();              // "a|b" -> weight (a beats b)
    this.versatility = new Map();
    for (const c of counters) {
      this.counters.set(`${c.brawler}|${c.beats}`, c.weight);
      this.versatility.set(c.brawler, (this.versatility.get(c.brawler) || 0) + c.weight);
      this.versatility.set(c.beats, (this.versatility.get(c.beats) || 0) - c.weight * .5);
    }
    this.stats = null;                      // set with setStats()
  }

  // stats: { map: Map(brawler -> {games,wins}), mapBattles, overall: Map(brawler->{games,wins}),
  //          vs: Map("a|b" -> {games,wins}), with: Map("a|b" -> {games,wins}) }
  setStats(stats) { this.stats = stats; }

  has(b, tag) { return b.tags.includes(tag); }

  // ---------- rule-based pieces ----------
  heurMap(b, map) {
    let s = (MODE_CLASS[map.mode] || {})[b.class] || 0;
    const reasons = [];
    if (map.openness === 2) {
      if (b.range === 'long') { s += .02; reasons.push('Long range suits this open map'); }
      if (b.range === 'short' && !this.has(b, 'dive')) s -= .02;
    } else if (map.openness === 0) {
      if (b.range === 'short' || this.has(b, 'lob')) { s += .015; reasons.push('Thrives on a closed map'); }
      if (b.class === 'Marksman') s -= .01;
    }
    s += Math.max(-3, Math.min(6, this.versatility.get(b.name) || 0)) * .0015;
    if (map.mode === 'Hot Zone' && this.has(b, 'zone')) s += .01;
    if (map.mode === 'Gem Grab' && (this.has(b, 'zone') || this.has(b, 'cc'))) s += .005;
    if (map.mode === 'Knockout' && this.has(b, 'burst')) s += .005;
    if (map.mode === 'Bounty' && b.range === 'long' && this.has(b, 'burst')) s += .005;
    if (map.mode === 'Heist' && this.has(b, 'burst')) s += .005;
    if (map.mode === 'Brawl Ball' && this.has(b, 'wall')) { s += .01; reasons.push('Wall break opens the goal'); }
    return { s, reasons };
  }

  // How much `a` beats `b` (rule-based), roughly -3..+3
  heurEdge(a, b, map) {
    let e = this.counters.get(`${a.name}|${b.name}`) || 0;
    e -= this.counters.get(`${b.name}|${a.name}`) || 0;
    const one = (x, y) => {
      let v = 0;
      if (this.has(x, 'shred') && y.class === 'Tank') v += 1;
      if (this.has(x, 'cc') && (y.class === 'Assassin' || y.class === 'Tank')) v += .5;
      if ((x.class === 'Assassin' || this.has(x, 'dive')) && (y.class === 'Marksman' || y.class === 'Artillery')) v += 1;
      if (this.has(x, 'anti') && this.has(y, 'heal')) v += 1;
      if (this.has(x, 'wall') && this.has(y, 'lob')) v += .5;
      if (x.class === 'Marksman' && y.class === 'Tank' && map && map.openness === 2) v += .5;
      if (this.has(x, 'lob') && map && map.openness === 0 && y.range === 'short' && !this.has(y, 'dive')) v += .5;
      return v;
    };
    return e + one(a, b) - one(b, a);
  }

  heurComp(b, allies, enemies) {
    let s = 0; const reasons = [];
    const ally = allies.map(n => this.byName.get(n)).filter(Boolean);
    const enemy = enemies.map(n => this.byName.get(n)).filter(Boolean);
    const sameClass = ally.filter(a => a.class === b.class).length;
    if (sameClass) s -= b.class === 'Tank' || b.class === 'Marksman' ? .02 * sameClass : .01 * sameClass;
    const enemyTanks = enemy.filter(e => e.class === 'Tank').length;
    if (enemyTanks && this.has(b, 'shred') && !ally.some(a => this.has(a, 'shred'))) { s += .015; reasons.push('Your team needs a tank answer'); }
    const enemyLob = enemy.filter(e => this.has(e, 'lob')).length;
    if (enemyLob && this.has(b, 'wall') && !ally.some(a => this.has(a, 'wall'))) { s += .01; reasons.push('Breaks walls the throwers hide behind'); }
    const enemyHeal = enemy.filter(e => this.has(e, 'heal')).length;
    if (enemyHeal && this.has(b, 'anti')) { s += .01; reasons.push('Anti-heal vs their sustain'); }
    if (!ally.some(a => a.range === 'long') && b.range === 'long' && ally.length) { s += .005; }
    return { s, reasons };
  }

  // ---------- data pieces ----------
  dataMap(name) {
    const st = this.stats; if (!st) return null;
    const m = st.map.get(name) || { games: 0, wins: 0 };
    const o = st.overall.get(name) || { games: 0, wins: 0 };
    let base = smooth(o.wins, o.games, 60);                   // overall in this bracket + meta
    // Early in a new meta, start from how the brawler did on this map last meta.
    const pm = st.prevMap && st.prevMap.get(name);
    if (pm && pm.games) base = smooth(pm.wins, pm.games, 40, base);
    const wr = smooth(m.wins, m.games, 40, base);             // on this map, shrunk toward that
    const pickRate = st.mapBattles ? m.games / st.mapBattles : 0;
    return { games: m.games, prevGames: pm?.games || 0, rawWr: m.games ? m.wins / m.games : null, wr, base, pickRate };
  }
  dataPair(kind, a, b) {
    const st = this.stats; if (!st) return null;
    const p = st[kind].get(`${a}|${b}`); if (!p || !p.games) return null;
    const o = st.overall.get(a) || { games: 0, wins: 0 };
    const base = smooth(o.wins, o.games, 60);
    return { games: p.games, delta: smooth(p.wins, p.games, 25, base) - base };
  }

  // ---------- public API ----------
  // Score every available brawler for `team` at this point of the draft.
  suggest({ map, allies, enemies, unavailable, isFirstPick = false, isLastPick = false }) {
    const out = [];
    const avail = this.brawlers.filter(b => !unavailable.has(b.name));
    for (const b of avail) {
      const reasons = [];
      let score = 0, games = 0;

      // map strength
      const hm = this.heurMap(b, map);
      const dm = this.dataMap(b.name);
      if (dm && (dm.games || dm.prevGames)) {
        const n = dm.games + dm.prevGames * 0.5;
        const conf = n / (n + 60);
        score += conf * (dm.wr - 0.5) + (1 - conf) * hm.s;
        games = dm.games;
        if (dm.wr - 0.5 > .02) reasons.push(`${(dm.wr * 100).toFixed(1)}% win rate here`);
      } else {
        score += hm.s; reasons.push(...hm.reasons.slice(0, 1));
      }

      // matchups vs each enemy
      const cw = isLastPick ? 1.3 : 1;
      for (const en of enemies) {
        const e = this.byName.get(en); if (!e) continue;
        const h = this.heurEdge(b, e, map) * .012;
        const d = this.dataPair('vs', b.name, en);
        const conf = d ? d.games / (d.games + 40) : 0;
        const v = (d ? conf * d.delta : 0) + (1 - conf) * h;
        score += v * cw;
        if (v > .012) reasons.push(`Counters ${en}`);
        if (v < -.012) reasons.push(`⚠ Weak into ${en}`);
      }
      // synergy with each ally
      for (const al of allies) {
        const d = this.dataPair('with', b.name, al);
        if (!d) continue;
        const conf = d.games / (d.games + 40);
        const v = conf * d.delta;
        score += v;
        if (v > .01) reasons.push(`Pairs well with ${al}`);
      }
      // composition
      const hc = this.heurComp(b, allies, enemies);
      score += hc.s; reasons.push(...hc.reasons);

      // first pick: avoid brawlers with lots of open counters
      if (isFirstPick) {
        const openCounters = avail.filter(x => x !== b && this.heurEdge(x, b, map) >= 1.5).length;
        score -= Math.min(openCounters, 8) * .003;
        if (openCounters <= 2) reasons.push('Safe blind pick');
      }

      out.push({ name: b.name, cls: b.class, score, games, pickRate: dm?.pickRate || 0, reasons: dedupe(reasons).slice(0, 3) });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  // Bans: the strongest, most-played brawlers on this map in this bracket.
  suggestBans({ map, unavailable }) {
    return this.brawlers.filter(b => !unavailable.has(b.name)).map(b => {
      const hm = this.heurMap(b, map);
      const dm = this.dataMap(b.name);
      let score = hm.s, reasons = [];
      if (dm && dm.games) {
        const conf = dm.games / (dm.games + 60);
        score = conf * (dm.wr - 0.5) + (1 - conf) * hm.s + dm.pickRate * .08;
        if (dm.pickRate > .15) reasons.push(`In ${(dm.pickRate * 100).toFixed(0)}% of games`);
        if (dm.wr > .52) reasons.push(`${(dm.wr * 100).toFixed(1)}% win rate`);
      } else reasons.push(...hm.reasons.slice(0, 1));
      return { name: b.name, cls: b.class, score, games: dm?.games || 0, pickRate: dm?.pickRate || 0, reasons };
    }).sort((a, b) => b.score - a.score);
  }

  // Tier list for a map
  tierList(map) {
    return this.suggestBans({ map, unavailable: new Set() }).map(r => {
      const dm = this.dataMap(r.name);
      return { ...r, wr: dm?.games ? dm.wr : null, rawWr: dm?.rawWr ?? null };
    });
  }

  // Rough win estimate for a finished draft (blue's chance)
  evaluate(map, blue, red) {
    const side = (mine, theirs) => {
      let s = 0;
      mine.forEach((n, i) => {
        const b = this.byName.get(n); if (!b) return;
        const dm = this.dataMap(n);
        const hm = this.heurMap(b, map).s;
        if (dm && dm.games) { const c = dm.games / (dm.games + 60); s += c * (dm.wr - .5) + (1 - c) * hm; } else s += hm;
        for (const en of theirs) {
          const e = this.byName.get(en); if (!e) continue;
          const d = this.dataPair('vs', n, en); const conf = d ? d.games / (d.games + 40) : 0;
          s += (d ? conf * d.delta : 0) + (1 - conf) * this.heurEdge(b, e, map) * .012 / 2;
        }
        s += this.heurComp(b, mine.slice(0, i), []).s;
      });
      return s;
    };
    const diff = side(blue, red) - side(red, blue);
    return Math.max(.1, Math.min(.9, 1 / (1 + Math.exp(-diff * 5))));
  }
}

const dedupe = a => [...new Set(a)];
