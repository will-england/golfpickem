/* Reads tournament results from ESPN's public (unofficial) golf feed.
   Used by the site while an event is on, and by tools/sync-results.js to save finals. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Feed = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const BASE = 'https://site.api.espn.com/apis/site/v2/sports/golf/';
  const DAY = 864e5;

  /** One golfer's (or team's) ESPN status as a short result code. See js/scoring.js. */
  function code(competitor, cutRound) {
    const s = competitor.status || {};
    const pos = s.position && s.position.displayName;
    if (/^T?\d+$/.test(pos || '')) return pos;
    const what = (s.type && s.type.description) || '';
    const madeCut = cutRound > 0 && s.period > cutRound ? '+' : '';
    if (/withdr/i.test(what)) return 'WD' + madeCut;
    if (/disq/i.test(what)) return 'DQ' + madeCut;
    if (/cut/i.test(what)) return 'MC';
    return null;
  }

  /** ESPN leaderboard JSON to { state, detail, golfers, scores, names }. */
  function parse(json) {
    const e = json.events && json.events[0];
    if (!e) throw new Error('ESPN returned no event');
    const type = e.status.type;
    const cutRound = (e.tournament && e.tournament.cutRound) || 0;
    const out = {
      id: String(e.id), name: e.name, detail: type.detail || type.description || '',
      state: /CANCEL/.test(type.name) ? 'canceled' : type.completed ? 'final' : type.state === 'in' ? 'live' : 'pre',
      golfers: {}, scores: {}, names: {},
    };
    for (const c of ((e.competitions && e.competitions[0]) || {}).competitors || []) {
      const result = code(c, cutRound);
      if (!result) continue;
      // Team events list both partners; each gets the team's finish.
      const people = c.athlete ? [c.athlete] : (c.roster || []).map(r => r.athlete);
      for (const a of people) {
        const id = String(a.id);
        out.golfers[id] = result;
        out.scores[id] = (c.score && c.score.displayValue) || '';
        out.names[id] = a.displayName;
      }
    }
    return out;
  }

  async function fetchEvent(id, fetchFn = fetch) {
    const r = await fetchFn(`${BASE}leaderboard?league=pga&event=${encodeURIComponent(id)}`);
    if (!r.ok) throw new Error(`ESPN event ${id}: HTTP ${r.status}`);
    const p = parse(await r.json());
    if (p.id !== String(id)) throw new Error(`Asked ESPN for event ${id}, got ${p.id}`);
    return p;
  }

  const startOf = ev => new Date(ev.start + 'T00:00:00-05:00').getTime();
  /** Events that have started and have no saved final yet. */
  const pending = (events, results, now = Date.now()) => events.filter(ev => now >= startOf(ev) && !results[ev.id]);
  /** Saved finals recent enough to re-check for late corrections. */
  const recent = (events, results, now = Date.now()) =>
    events.filter(ev => results[ev.id] && now < new Date(ev.end + 'T00:00:00-05:00').getTime() + 4 * DAY);

  return { parse, code, fetchEvent, pending, recent };
});
