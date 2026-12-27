// Adds or replaces a team from the text the pick page copies. Paste it in and finish with Ctrl-D:
//   node tools/add-entry.js
// Add a swap instead:
//   node tools/add-entry.js swap "Team name" <after round> "Golfer out" "Golfer in"
const fs = require('fs');
const path = require('path');
const Scoring = require('../js/scoring.js');
const dir = path.join(__dirname, '..', 'data');
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const plain = s => s.replace(/ø/gi, 'o').replace(/æ/gi, 'ae').normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();

function find(name, golfers) {
  const m = golfers.filter(g => plain(g.name) === plain(name));
  if (m.length !== 1) throw new Error(`No golfer named "${name}"`);
  return m[0].id;
}
function parse(text, config, golfers) {
  const entry = { name: '', picks: {}, swaps: [] };
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([^:]+):\s*(.+?)\s*$/.exec(line);
    if (!m) continue;
    if (/^team$/i.test(m[1])) entry.name = m[2];
    const slot = config.slots.find(s => s.label.toLowerCase() === m[1].trim().toLowerCase());
    if (slot) entry.picks[slot.id] = m[2].split(',').map(n => find(n.trim(), golfers));
  }
  if (!entry.name) throw new Error('No "Team:" line');
  return entry;
}
module.exports = { parse, find };

if (require.main === module) {
  try {
    const config = read('config.json'), golfers = read('golfers.json'), entries = read('entries.json');
    const byId = Object.fromEntries(golfers.map(g => [g.id, g]));
    let entry;
    if (process.argv[2] === 'swap') {
      const [, , , name, after, out, into] = process.argv;
      entry = entries.find(e => e.name === name);
      if (!entry || !into) throw new Error(entry ? 'Usage: swap "Team" <after round> "Out" "In"' : `No team named "${name}"`);
      entry = { ...entry, swaps: [...(entry.swaps || []), { afterRound: Number(after), out: find(out, golfers), in: find(into, golfers) }] };
    } else entry = parse(fs.readFileSync(0, 'utf8'), config, golfers);
    const issues = Scoring.validateEntry(entry, byId, config);
    if (issues.length) throw new Error(issues.join('\n'));
    const i = entries.findIndex(e => e.name.toLowerCase() === entry.name.toLowerCase());
    if (i >= 0) entries[i] = { ...entry, name: entries[i].name }; else entries.push(entry);
    fs.writeFileSync(path.join(dir, 'entries.json'), '[\n' + entries.map(e => '  ' + JSON.stringify(e)).join(',\n') + '\n]\n');
    console.log(`${entry.name} saved. ${entries.length} team(s) in.`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
