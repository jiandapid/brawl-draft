# DraftLab

A free, unlimited ranked draft assistant: a pick/ban simulator with suggestions based on ranked stats for **Mythic**, **Legendary** and **Masters**.

Fan-made. Not affiliated with or endorsed by Supercell.

## What it does
- **Draft simulator:** pick a map, choose or flip for first pick, enter 3 bans per team, then pick in the ranked 1-2-2-1 order.
- **Suggestions:** ranks every available brawler for whoever is picking. It weighs win rate on the map at your rank, matchups against enemy picks, synergy with your picks and team makeup. Each suggestion lists its reasons.
- **Ban suggestions:** the strongest, most-played brawlers on the map at your rank.
- **Map tier list:** S to D tiers for each map and rank.
- **Save & share:** saves a finished draft and gives you a short link.

When a map doesn't have enough ranked games yet, the app falls back to rule-based estimates (class vs map type, hand-picked counters). It switches to real stats as data comes in.

## How the data works
`collector/collect.mjs` reads ranked games (`soloRanked`) from the official Brawl Stars API battle logs. It groups each game by the players' average rank: Mythic 13-15, Legendary 16-18, Masters 19+. Then it sends the games to Supabase, which keeps running totals for:
- each brawler on each map
- each brawler against each enemy
- each pair of brawlers on the same team

The GitHub Action `.github/workflows/collect.yml` runs the collector every hour.

### Setup (once)
1. Make an API key at https://developer.brawlstars.com and allow the IP **45.79.218.79** (RoyaleAPI's proxy, which GitHub Actions needs because their IP changes).
2. In this repo go to **Settings → Secrets and variables → Actions** and add:
   - `BS_API_KEY`: your Supercell key
   - `INGEST_KEY`: the ingest secret you were given
3. Open **Actions → Collect ranked stats → Run workflow** to start the first collection.

You can also run it on your own computer with a key made for your own IP:
```
BS_API_KEY=... INGEST_KEY=... BS_API_BASE=https://api.brawlstars.com/v1 node collector/collect.mjs
```

## Hosting
Static site. GitHub Pages: **Settings → Pages → Deploy from a branch → main / root**.

## Editing game data
`js/data.js` holds brawlers, the ranked map pool and counters. After editing, run `node scripts/seed.mjs > seed.sql` and run that file in the Supabase SQL editor.
