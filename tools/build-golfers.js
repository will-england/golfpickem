// Rebuilds data/golfers.json, prices included, from tools/ranking.txt, rookies.txt and full-schedule.txt. Run: node tools/build-golfers.js
// Golfers are matched to ESPN ids by name, using everyone ESPN lists in last season's events
// on the PGA Tour, DP World Tour, LIV and Korn Ferry Tour.
// Prices: projected points / pointsPerDollar, never below minPrice (both in data/config.json).
// Also scores last season with this league's rules (the "2026 points" column) and refreshes data/preview/.
const fs = require('fs');
const path = require('path');
const Feed = require('../js/feed.js');
const Scoring = require('../js/scoring.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const list = f => read(f).split('\n').map(l => l.trim()).filter(l => l && l[0] !== '#');
const key = s => s.replace(/ø/gi, 'o').replace(/æ/gi, 'ae').normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
const rows = a => '[\n' + a.map(x => '  ' + JSON.stringify(x)).join(',\n') + '\n]\n';

(async () => {
  const config = JSON.parse(read('data/config.json'));
  const last = config.season - 1;
  const ids = {};
  for (const tour of ['pga', 'eur', 'liv', 'ntw']) {
    const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/golf/${tour}/scoreboard?dates=${last}`);
    if (!r.ok) throw new Error(`${tour}: HTTP ${r.status}`);
    for (const e of (await r.json()).events) for (const c of e.competitions || []) for (const x of c.competitors || [])
      if (x.athlete) (ids[key(x.athlete.displayName)] ||= new Set()).add(String(x.id));
  }
  // Last season under this league's scoring.
  const events = JSON.parse(read('data/preview/events.json')), results = {};
  for (const ev of events) results[ev.id] = { golfers: (await Feed.fetchEvent(ev.id)).golfers };
  const totals = Scoring.golferTotals({ config, events, results });

  const golfers = {}, missing = [];
  const add = name => {
    const found = [...(ids[key(name)] || [])];
    if (found.length !== 1) { if (!missing.includes(name)) missing.push(name); return null; }
    return golfers[found[0]] ||= { id: found[0], name, rank: null };
  };
  for (const line of list('tools/ranking.txt')) {
    const [rank, name] = line.split('|'), g = add(name);
    if (g) g.rank = Number(rank);
  }
  for (const name of list('tools/rookies.txt')) { const g = add(name); if (g) g.rookie = true; }
  for (const g of Object.values(golfers)) { const t = totals[g.id]; g.lastPoints = t ? t.points : 0; g.lastStarts = t ? t.starts : 0; }

  // What world rank alone suggests: a curve fitted to last season's regulars (12 or more starts).
  const regulars = Object.values(golfers).filter(g => g.rank && g.lastStarts >= 12);
  const X = regulars.map(g => Math.log(g.rank + 3)), Y = regulars.map(g => Math.log(g.lastPoints + 20));
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length, mx = mean(X), my = mean(Y);
  const slope = X.reduce((s, x, i) => s + (x - mx) * (Y[i] - my), 0) / X.reduce((s, x) => s + (x - mx) ** 2, 0);
  const curve = rank => Math.max(0, Math.exp(my + slope * (Math.log(rank + 3) - mx)) - 20);
  const full = new Set(list('tools/full-schedule.txt').map(key));
  for (const g of Object.values(golfers)) {
    const byRank = curve(g.rank || 250), fullTime = g.rookie || full.has(key(g.name));
    let projected = (byRank + g.lastPoints) / 2;
    if (fullTime) projected = byRank;                                              // full schedule, little evidence from last season
    else if (g.lastStarts < 8) { projected = (byRank * 0.25 + g.lastPoints) / 2; g.few = true; }   // mostly majors
    g.price = Math.max(config.pricing.minPrice, Math.round(projected / config.pricing.pointsPerDollar));
  }
  const out = Object.values(golfers).sort((a, b) => b.price - a.price || (a.rank || 999) - (b.rank || 999) || a.name.localeCompare(b.name));
  fs.writeFileSync(path.join(root, 'data/golfers.json'), rows(out));
  require('./sync-results.js').writeResults(path.join(root, 'data/preview/results.json'), results);
  console.log(`${out.length} golfers saved.`);
  if (missing.length) console.log('No single ESPN match, left out:', missing.join(', '));
})().catch(e => { console.error(e); process.exit(1); });
