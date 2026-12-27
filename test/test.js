// Run: node test/test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const S = require('../js/scoring.js');
const F = require('../js/feed.js');
const { parse } = require('../tools/add-entry.js');
const { sync } = require('../tools/sync-results.js');
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
const config = read('config.json'), golfers = read('golfers.json'), events = read('events.json');
let n = 0;
const queue = [];
const test = (name, fn) => queue.push([name, fn]);

test('finish points', () => {
  const p = c => S.basePoints(c, config);
  assert.deepStrictEqual(['1', '2', 'T2', 'T3', 'T5', '6', 'T10', 'T11', '25', 'T26', 'MC', 'WD', 'WD+'].map(p), [100, 60, 60, 40, 30, 20, 20, 10, 10, 4, 0, 0, 4]);
});
test('event multipliers and winner bonuses', () => {
  const p = (c, t) => S.eventPoints(c, t, config);
  assert.deepStrictEqual([p('1', 'major'), p('1', 'elite'), p('1', 'signature'), p('1', 'regular'), p('1', 'alternate')], [500, 300, 150, 100, 50]);
  assert.strictEqual(p('T8', 'signature'), 30);
  assert.strictEqual(p('2', 'major'), 180);
  assert.strictEqual(p('MC', 'major'), 0);
});

// A small made-up league: one event in each of two rounds, with a swap after Round 1.
const mini = {
  config, golfers,
  events: [{ id: 'a', round: 1, type: 'regular' }, { id: 'b', round: 2, type: 'major' }],
  results: { a: { golfers: { x: '1', y: '2' } }, b: { golfers: { x: '1', y: '2' } } },
  entries: [
    { name: 'Swapper', picks: ['x'], swaps: [{ afterRound: 1, out: 'x', in: 'y' }] },
    { name: 'Keeper', picks: ['x'] },
    { name: 'Late', picks: ['y'] },
  ],
};
test('swaps keep earned points and start next round', () => {
  const [s, k, l] = S.standings(mini);
  assert.deepStrictEqual([s.rounds[1], s.rounds[2], s.total, s.majors], [100, 180, 280, 180]);
  assert.strictEqual(k.total, 600);
  assert.strictEqual(l.total, 240);
  assert.deepStrictEqual(s.golfers.map(g => [g.golfer, g.points]), [['x', 100], ['y', 180]]);
});
test('ranking, shared places and the majors tiebreak', () => {
  const row = (name, total, majors) => ({ name, total, majors, rounds: { 1: 5 } });
  const r = S.ranked([row('A', 100, 0), row('B', 100, 30), row('C', 90, 0), row('D', 90, 0)], 0);
  assert.deepStrictEqual(r.map(x => [x.row.name, x.rank, x.tied]), [['B', 1, false], ['A', 2, false], ['C', 3, true], ['D', 3, true]]);
  assert.ok(S.ranked([row('A', 1, 0), row('B', 2, 0)], 1).every(x => x.rank === 1));
});
test('season data is complete', () => {
  assert.strictEqual(events.length, 36);
  assert.deepStrictEqual([1, 2, 3, 4].map(r => events.filter(e => e.round === r).length), [10, 10, 10, 6]);
  assert.strictEqual(events.filter(e => e.type === 'major').length, 4);
  assert.ok(events.every(e => config.eventTypes[e.type] && e.start <= e.end && e.start >= config.rounds[e.round - 1].start && e.end <= config.rounds[e.round - 1].end));
  assert.strictEqual(new Set(golfers.map(g => g.id)).size, golfers.length);
  assert.ok(golfers.every(g => Number.isInteger(g.price) && g.price >= config.pricing.minPrice && g.price < config.budget));
});
test('saved teams are valid', () => assert.deepStrictEqual(S.validate({ config, golfers, entries: read('entries.json') }), []));

// One star plus seven golfers at the lowest price.
const star = golfers.reduce((a, b) => (b.price > a.price ? b : a));
const cheap = golfers.filter(g => g.price === config.pricing.minPrice);
const text = ["Golf Pick'em 2027", 'Team: Pat', `Golfers: ${[star, ...cheap.slice(0, 7)].map(g => g.name).join(', ')}`, 'Spent: $1 of $200'].join('\n');
const byId = Object.fromEntries(golfers.map(g => [g.id, g]));
test('copied picks read back as a valid team', () => {
  const e = parse(text, golfers);
  assert.strictEqual(e.name, 'Pat');
  assert.deepStrictEqual(S.validateEntry(e, byId, config), []);
});
test('a player with no picks yet is fine and scores nothing', () => {
  const e = [{ name: 'Pat', picks: [], swaps: [] }];
  assert.ok(S.isPending(e[0]));
  assert.deepStrictEqual(S.validate({ config, golfers, entries: e }), []);
  assert.strictEqual(S.standings({ ...mini, entries: e })[0].total, 0);
});
test('bad teams are caught', () => {
  const e = parse(text, golfers), pricey = golfers.slice().sort((a, b) => b.price - a.price);
  const bad = c => S.validateEntry({ ...e, ...c }, byId, config).length > 0;
  const swap = (afterRound, out, into) => ({ afterRound, out: out.id, in: into.id });
  assert.ok(bad({ picks: pricey.slice(0, 8).map(g => g.id) }), 'over budget');
  assert.ok(bad({ picks: [...e.picks.slice(0, 7), e.picks[0]] }), 'same golfer twice');
  assert.ok(bad({ picks: e.picks.slice(0, 7) }), 'too few');
  assert.ok(bad({ picks: [...e.picks.slice(0, 7), 'nobody'] }), 'unknown golfer');
  assert.ok(bad({ swaps: [swap(4, star, cheap[8])] }), 'swap after the last round');
  assert.ok(bad({ swaps: [swap(1, star, cheap[0])] }), 'swap for a golfer already on the team');
  assert.ok(bad({ swaps: [swap(1, star, cheap[8]), swap(1, cheap[0], cheap[9])] }), 'two swaps at one break');
  assert.ok(!bad({ swaps: [swap(1, star, cheap[8]), swap(2, cheap[8], star)] }), 'two legal swaps');
  // Fill up to the budget, then try to upgrade.
  const c = { rosterSize: 2, budget: 30, rounds: config.rounds }, b = { a: { name: 'A', price: 20 }, b: { name: 'B', price: 5 }, c: { name: 'C', price: 10 }, d: { name: 'D', price: 11 } };
  const go = into => S.validateEntry({ picks: ['a', 'b'], swaps: [{ afterRound: 1, out: 'b', in: into }] }, b, c).length;
  assert.deepStrictEqual([go('c'), go('d')], [0, 1], 'a swap can use unspent budget, and no more');
});

// ESPN feed, with made-up JSON in the feed's shape.
const comp = (id, pos, what, period) => ({ athlete: { id, displayName: 'G' + id }, score: { displayValue: '-1' }, status: { period, type: { description: what }, position: { displayName: pos } } });
const board = (list, type = { name: 'STATUS_FINAL', completed: true, state: 'post' }) => ({ events: [{ id: '9', name: 'Test', status: { type }, tournament: { cutRound: 2 }, competitions: [{ competitors: list }] }] });
test('feed codes', () => {
  const r = F.parse(board([comp('1', '1', 'Finish', 4), comp('2', 'T2', 'Finish', 4), comp('3', '-', 'Missed Cut', 2), comp('4', '-', 'Withdrawn', 1), comp('5', '-', 'Withdrawn', 3)]));
  assert.deepStrictEqual(r.golfers, { 1: '1', 2: 'T2', 3: 'MC', 4: 'WD', 5: 'WD+' });
  assert.strictEqual(r.state, 'final');
});
test('team events credit both partners', () => {
  const t = { ...comp('0', 'T4', 'Finish', 4), athlete: undefined, roster: [{ athlete: { id: 7, displayName: 'A' } }, { athlete: { id: 8, displayName: 'B' } }] };
  assert.deepStrictEqual(F.parse(board([t])).golfers, { 7: 'T4', 8: 'T4' });
});
test('sync saves full finals only, and leaves hand-entered ones alone', async () => {
  const ev = [{ id: '9', name: 'Test', start: '2027-02-04', end: '2027-02-07' }], now = Date.parse('2027-02-08T12:00:00Z');
  const full = [comp('1', '1', 'Finish', 4), ...Array.from({ length: 30 }, (_, i) => comp(String(i + 2), String(i + 2), 'Finish', 4))];
  const go = async (json, results = {}) => { const out = await sync({ events: ev, results, now, log: () => {}, fetchFn: async () => ({ ok: true, json: async () => json }) }); return { ...out, results }; };
  assert.strictEqual((await go(board(full))).results['9'].golfers['1'], '1');
  assert.strictEqual((await go(board(full.slice(0, 5)))).changed.length, 0);
  assert.strictEqual((await go(board(full, { name: 'STATUS_IN_PROGRESS', completed: false, state: 'in' }))).changed.length, 0);
  const manual = { 9: { manual: true, golfers: { 5: '1' } } };
  assert.strictEqual((await go(board(full), manual)).changed.length, 0);
  assert.strictEqual((await sync({ events: ev, results: {}, now, log: () => {}, fetchFn: async () => ({ ok: false, status: 500 }) })).failed, 1);
});

(async () => {
  for (const [name, fn] of queue) { try { await fn(); n++; } catch (e) { console.error(`FAILED: ${name}\n`, e); process.exitCode = 1; } }
  console.log(`${n} of ${queue.length} tests passed`);
})();
