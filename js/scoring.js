/* Golf pick'em scoring engine. Pure functions, no DOM. Works in the browser (window.Scoring) and Node (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Scoring = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * A saved result is one short code per golfer:
   *   "1", "T5", "43"  final position       "MC"  missed the cut
   *   "WD" / "DQ"      out before the cut (or at an event with no cut)
   *   "WD+" / "DQ+"    out after making the cut
   */
  function basePoints(code, config) {
    if (!code) return 0;
    const pos = /^T?(\d+)$/.exec(code);
    if (pos) {
      const n = Number(pos[1]);
      const row = config.finishPoints.find(f => n <= f.top);
      return row ? row.points : config.madeCutPoints;
    }
    return code.endsWith('+') ? config.madeCutPoints : 0;
  }

  /** Points for one golfer at one event: finish points times the event's multiplier, plus any winner's bonus. */
  function eventPoints(code, type, config) {
    const t = config.eventTypes[type];
    return basePoints(code, config) * t.multiplier + (code === '1' ? t.winBonus : 0);
  }

  /** A team's golfers in a given round, after its swaps so far. */
  function lineup(entry, round) {
    const team = (entry.picks || []).slice();
    const swaps = (entry.swaps || []).slice().sort((a, b) => a.afterRound - b.afterRound);
    for (const w of swaps) {
      if (w.afterRound >= round) break;
      const i = team.indexOf(w.out);
      if (i >= 0) team[i] = w.in;
    }
    return team;
  }

  const cost = (ids, golferById) => ids.reduce((n, id) => n + (golferById[id] ? golferById[id].price : 0), 0);

  /** Full scoring for the league. `results` is { eventId: { golfers: { golferId: code } } }. */
  function standings(data) {
    const { config, events, results, entries } = data;
    const rounds = config.rounds.map(r => r.id);
    const rows = entries.map(entry => {
      const row = { name: entry.name, entry, total: 0, majors: 0, rounds: {}, golfers: [], events: {} };
      const byGolfer = {};
      for (const rd of rounds) {
        row.rounds[rd] = 0;
        for (const golfer of lineup(entry, rd)) {
          const g = byGolfer[golfer] || (byGolfer[golfer] = { golfer, points: 0, rounds: [], events: [] });
          g.rounds.push(rd);
          for (const ev of events) {
            const res = ev.round === rd && results[ev.id];
            const code = res && res.golfers[golfer];
            if (!code) continue;
            const points = eventPoints(code, ev.type, config);
            g.points += points;
            g.events.push({ event: ev.id, code, points });
            row.events[ev.id] = (row.events[ev.id] || 0) + points;
            row.rounds[rd] += points;
            row.total += points;
            if (ev.type === 'major') row.majors += points;
          }
        }
      }
      row.golfers = Object.values(byGolfer);
      return row;
    });
    return rows;
  }

  /** Sort rows by the season total or one round, with shared ranks. Majors break season ties. */
  function ranked(rows, round) {
    const val = r => (round ? r.rounds[round] : r.total);
    const tie = r => (round ? 0 : r.majors);
    const out = rows.slice().sort((a, b) => val(b) - val(a) || tie(b) - tie(a) || a.name.localeCompare(b.name));
    let rank = 0;
    return out.map((r, i) => {
      const p = out[i - 1];
      if (!p || val(p) !== val(r) || tie(p) !== tie(r)) rank = i + 1;
      return { rank, row: r, points: val(r), tied: false };
    }).map((x, i, all) => Object.assign(x, { tied: all.filter(o => o.rank === x.rank).length > 1 }));
  }

  /** Season points per golfer, whoever picked them. */
  function golferTotals(data) {
    const out = {};
    for (const ev of data.events) {
      const res = data.results[ev.id];
      if (!res) continue;
      for (const [id, code] of Object.entries(res.golfers)) {
        const g = out[id] || (out[id] = { points: 0, starts: 0, wins: 0, top10: 0, events: [] });
        const points = eventPoints(code, ev.type, data.config);
        const pos = /^T?(\d+)$/.exec(code);
        g.points += points;
        g.starts++;
        if (code === '1') g.wins++;
        if (pos && Number(pos[1]) <= 10) g.top10++;
        g.events.push({ event: ev.id, code, points });
      }
    }
    return out;
  }

  /** Problems with one team, in plain words. */
  function validateEntry(entry, golferById, config) {
    const issues = [];
    const name = id => (golferById[id] ? golferById[id].name : `golfer ${id}`);
    const picks = entry.picks || [];
    const overBudget = ids => Math.max(0, cost(ids, golferById) - config.budget);
    if (picks.length !== config.rosterSize) issues.push(`Needs ${config.rosterSize} golfers, has ${picks.length}`);
    picks.forEach((id, i) => {
      if (!golferById[id]) issues.push(`Unknown golfer "${id}"`);
      if (picks.indexOf(id) !== i) issues.push(`${name(id)} is picked twice`);
    });
    if (overBudget(picks)) issues.push(`Over the $${config.budget} budget by $${overBudget(picks)}`);
    const used = new Set();
    for (const w of (entry.swaps || []).slice().sort((a, b) => a.afterRound - b.afterRound)) {
      const at = `Swap after Round ${w.afterRound}`;
      if (used.has(w.afterRound)) issues.push(`More than one swap after Round ${w.afterRound}`);
      used.add(w.afterRound);
      if (!(w.afterRound >= 1 && w.afterRound < config.rounds.length)) { issues.push(`Swap has a bad round: ${w.afterRound}`); continue; }
      const before = lineup(entry, w.afterRound);
      if (!before.includes(w.out)) { issues.push(`${at}: ${name(w.out)} isn't on the team`); continue; }
      if (before.includes(w.in)) issues.push(`${at}: ${name(w.in)} is already on the team`);
      if (!golferById[w.in]) issues.push(`${at}: unknown golfer "${w.in}"`);
      const over = overBudget(before.map(id => (id === w.out ? w.in : id)));
      if (over) issues.push(`${at}: ${name(w.in)} puts the team $${over} over budget`);
    }
    return issues;
  }

  /** A player who has joined but hasn't sent picks yet. */
  const isPending = entry => !(entry.picks || []).length;

  function validate(data) {
    const golferById = Object.fromEntries(data.golfers.map(g => [g.id, g]));
    const issues = [];
    const names = new Set();
    for (const e of data.entries) {
      if (names.has(e.name)) issues.push(`Two teams are named ${e.name}`);
      names.add(e.name);
      if (!isPending(e)) validateEntry(e, golferById, data.config).forEach(m => issues.push(`${e.name}: ${m}`));
    }
    return issues;
  }

  return { basePoints, eventPoints, lineup, standings, ranked, golferTotals, cost, isPending, validateEntry, validate };
});
