// Saves final results from ESPN into data/results.json. Run: node tools/sync-results.js
// The "Sync results" GitHub Action runs this every hour and commits any change.
// It re-checks each final for a few days so late corrections are picked up too.
const fs = require('fs');
const path = require('path');
const Feed = require('../js/feed.js');

const dir = path.join(__dirname, '..', 'data');
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

function writeResults(file, results) {
  const lines = Object.entries(results).map(([id, r]) => `  ${JSON.stringify(id)}: ${JSON.stringify(r)}`);
  fs.writeFileSync(file, lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n');
}

async function sync({ events, results, now = Date.now(), fetchFn = fetch, log = console.log }) {
  const changed = [];
  let failed = 0;
  for (const ev of [...Feed.pending(events, results, now), ...Feed.recent(events, results, now)]) {
    try {
      const r = await Feed.fetchEvent(ev.id, fetchFn);
      const old = results[ev.id];
      if (old && old.manual) { log(`${ev.name}: entered by hand, left alone`); continue; }
      let next = null;
      if (r.state === 'canceled') next = { canceled: true, golfers: {} };
      else if (r.state === 'final') {
        const codes = Object.values(r.golfers);
        // Don't save a half-filled board: a real final has one winner and a full set of places.
        if (codes.filter(c => c === '1').length < 1 || codes.length < 20) { log(`${ev.name}: final, but the board looks incomplete`); continue; }
        next = { golfers: r.golfers };
      } else { log(`${ev.name}: ${r.detail || r.state}`); continue; }
      const sorted = Object.fromEntries(Object.entries(next.golfers).sort((a, b) => Number(a[0]) - Number(b[0])));
      next.golfers = sorted;
      if (JSON.stringify(old) === JSON.stringify(next)) continue;
      results[ev.id] = next;
      changed.push(`${ev.name}: ${old ? 'corrected' : next.canceled ? 'canceled' : 'final'}`);
    } catch (err) { failed++; log(`${ev.name}: ${err.message}`); }
  }
  return { changed, failed };
}

module.exports = { sync, writeResults };

if (require.main === module) (async () => {
  const events = read('events.json'), results = read('results.json'), config = read('config.json');
  const { changed, failed } = await sync({ events, results });
  if (changed.length) {
    writeResults(path.join(dir, 'results.json'), results);
    config.lastUpdated = new Date().toISOString();
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config, null, 2) + '\n');
    const msg = `Results from ESPN\n\n${changed.join('\n')}\n`;
    console.log(msg);
    if (process.env.RUNNER_TEMP) fs.writeFileSync(path.join(process.env.RUNNER_TEMP, 'commit-msg.txt'), msg);
  } else console.log('Nothing new.');
  if (failed) process.exitCode = 1;   // shows the run as failed, so a broken feed gets noticed
})();
