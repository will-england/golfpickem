/* Golf Pick'em UI: loads data/*.json and renders hash-routed pages. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const $app = $('app');
  const PREVIEW = new URLSearchParams(location.search).has('preview');
  let D = null;
  let sortBy = 0;                                    // 0 = season total, 1-4 = that round
  let golferView = { q: '', sort: '' };
  let lastRoute = null;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pts = n => (n % 1 ? n.toFixed(1) : String(n));
  const day = (iso, opts = { month: 'short', day: 'numeric' }) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, opts);
  const span = e => (e.start.slice(0, 7) === e.end.slice(0, 7) ? `${day(e.start)}–${Number(e.end.slice(8))}` : `${day(e.start)} – ${day(e.end)}`);
  const locked = () => PREVIEW || Date.now() >= new Date(D.config.lockTime).getTime();
  const lockText = () => new Date(D.config.lockTime).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }) + ' ET';
  const golfer = id => D.golferById[id] || { id, name: D.names[id] || 'Unknown golfer' };
  const teamHref = name => '#/team/' + encodeURIComponent(name);
  const typeTag = t => (t === 'regular' ? '' : `<span class="tag ${t}">${esc(D.config.eventTypes[t].short || D.config.eventTypes[t].label)} ×${D.config.eventTypes[t].multiplier}</span>`);
  const codeText = c => ({ MC: 'Missed cut', WD: 'Withdrew', DQ: 'Disqualified', 'WD+': 'Withdrew after cut', 'DQ+': 'Disqualified after cut' }[c] || (c === '1' ? 'Won' : c));

  async function load() {
    const get = f => fetch('data/' + f, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); });
    const p = PREVIEW ? 'preview/' : '';
    const [config, golfers, events, results, entries] = await Promise.all(
      ['config.json', 'golfers.json', p + 'events.json', p + 'results.json', p + 'entries.json'].map(get));
    if (PREVIEW) config.season = events[0].start.slice(0, 4);
    D = { config, golfers, events, results, saved: results, entries, names: {}, live: {}, scores: {},
      golferById: Object.fromEntries(golfers.map(g => [g.id, g])) };
    D.issues = Scoring.validate(D);
    if (locked()) for (const e of entries) if (Scoring.isPending(e)) D.issues.push(`${e.name}: no picks, and teams are locked`);
    recompute();
  }

  function recompute() {
    const liveGolfers = Object.fromEntries(Object.entries(D.live).map(([id, l]) => [id, { golfers: l.golfers }]));
    D.results = Object.assign({}, D.saved, liveGolfers);
    D.rows = Scoring.standings(D);
    D.totals = Scoring.golferTotals(D);
    D.owners = {};
    const round = currentRound();
    if (locked()) for (const e of D.entries) for (const id of Scoring.lineup(e, round)) (D.owners[id] ||= []).push(e.name);
  }

  const isDone = e => !!D.saved[e.id];
  const roundEvents = r => D.events.filter(e => e.round === r);
  const roundDone = r => roundEvents(r).every(isDone);
  const roundBegun = r => roundEvents(r).some(e => D.results[e.id]);
  const currentRound = () => { const r = D.config.rounds.find(x => !roundDone(x.id)); return r ? r.id : D.config.rounds.length; };
  const nextEvent = () => D.events.find(e => !isDone(e));

  // ---------- Live results: while an event is on, ask ESPN every two minutes ----------
  async function poll() {
    let on = false;
    try {
      const live = {};
      for (const e of Feed.pending(D.events, D.saved)) {
        const r = await Feed.fetchEvent(e.id);
        if ((r.state === 'live' || r.state === 'final') && Object.keys(r.golfers).length) {
          live[e.id] = r;
          Object.assign(D.names, r.names);
        }
        on = true;
      }
      const sig = JSON.stringify(live);
      if (sig !== D.liveSig) { D.liveSig = sig; D.live = live; recompute(); if (lastRoute !== 'pick') render(); }
    } catch (err) { console.warn('Live results unavailable:', err); }
    setTimeout(poll, on ? 120e3 : 600e3);
  }
  const liveNote = () => Object.keys(D.live).map(id => {
    const l = D.live[id], e = D.events.find(x => x.id === id);
    return `<p><span class="live">${l.state === 'final' ? 'Just finished' : 'Live'}</span> <a href="#/event/${esc(id)}">${esc(e.name)}</a>, ${esc(l.detail)}. ${l.state === 'final' ? 'Points are waiting for the final check.' : 'Points assume current positions hold.'}</p>`;
  }).join('');

  // ---------- Pages ----------
  const scene = () => `<svg viewBox="0 140 1200 280" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
    <defs><linearGradient id="grn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8fd07a"/><stop offset="1" stop-color="#4fa55c"/></linearGradient></defs>
    <path d="M0 270C170 215 330 250 500 228S820 170 960 200s180 20 240 5V420H0Z" fill="#a9d3c0"/>
    <path d="M0 305C200 262 380 300 560 272S900 226 1200 262V420H0Z" fill="#5fa583"/>
    <g fill="#2f7a5b"><ellipse cx="1150" cy="246" rx="66" ry="50"/><ellipse cx="1080" cy="258" rx="42" ry="30"/></g>
    <path d="M0 352C240 300 470 330 690 300S1040 270 1200 296V420H0Z" fill="#2f8a58"/>
    <path d="M640 420C700 350 800 318 930 312s230 22 270 52V420Z" fill="url(#grn)"/>
    <path d="M700 392c36-26 104-28 134-10s-10 38-62 40-94-14-72-30Z" fill="#f3e3b3"/><path d="M700 392c36-26 104-28 134-10-46-6-92-2-134 10Z" fill="#d8c287"/>
    <path d="M962 350l92 18-6 5-90-20Z" fill="#3b8a4c"/>
    <ellipse cx="960" cy="352" rx="13" ry="4.5" fill="#12402c"/><path d="M960 352V148" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M962 352V148" stroke="#b9c9c2" stroke-width="1.5"/>
    <path d="M963 150c30-9 46 12 84 4-10 12-10 24 0 38-38 8-54-13-84-4Z" fill="#ffd23f"/><path d="M963 172c30-9 54 12 78 8 1 4 3 8 6 12-38 8-54-13-84-4Z" fill="#e9b21c"/>
    <ellipse cx="906" cy="367" rx="10" ry="3" fill="#3b8a4c"/><circle cx="902" cy="360" r="7" fill="#fff"/><path d="M896 363a7 7 0 0 0 13-2 8 8 0 0 1-13 2Z" fill="#c9d6cf"/>
  </svg>`;

  function viewStandings() {
    const { config, entries, rows } = D;
    const any = Object.keys(D.results).length > 0;
    const next = nextEvent();
    const season = Scoring.ranked(rows, 0);
    let title, sub, actions = '';
    if (!locked()) {
      const days = Math.ceil((new Date(config.lockTime) - Date.now()) / 864e5);
      title = `Eight golfers, $${config.budget} to spend`;
      sub = `Picks are due ${esc(lockText())}. That's ${days === 1 ? 'today or tomorrow' : days + ' days away'}.`;
      actions = `<div class="actions"><a class="btn" href="#/pick">Make your picks</a><a class="btn plain" href="?preview" style="color:#08281d">See a sample season</a></div>`;
    } else if (!any || !rows.length) {
      title = 'Teams are locked';
      sub = next ? `${esc(next.name)} starts ${esc(day(next.start, { weekday: 'long', month: 'long', day: 'numeric' }))}.` : '';
    } else {
      const top = season.filter(x => x.rank === 1), done = !next, second = season.find(x => x.rank > 1);
      const names = top.map(x => x.row.name).join(' and ');
      title = `${esc(names)} ${done ? (top.length > 1 ? 'share the title' : 'wins the season') : top.length > 1 ? 'share the lead' : `leads${second ? ' by ' + pts(top[0].points - second.points) : ''}`}`;
      sub = done ? `Final total: ${pts(top[0].points)} points.` : `${D.events.filter(isDone).length} of ${D.events.length} events played. ${D.live[next.id] ? 'On now' : 'Next'}: ${esc(next.name)}, ${esc(span(next))}.`;
    }
    let html = `<section class="hero">${scene()}<div class="in"><h1>${title}</h1><p>${sub}</p>${actions}</div></section><div class="wrap over stackv">`;

    if (!locked()) {
      html += `<div class="facts"><div><b>${entries.filter(e => !Scoring.isPending(e)).length} of ${entries.length}</b>teams in</div>
        <div><b>${esc(day(D.events[0].start))}</b>first event</div><div><b>${D.events.length}</b>events, 4 rounds</div></div>`;
      html += entries.length ? `<h2>Players</h2><ul class="list">${entries.map(e => `<li><div class="row two"><span class="t">${esc(e.name)}</span><span class="r">${Scoring.isPending(e) ? '<span class="soft">Waiting for picks</span>' : '<b>Picks in</b>'}</span></div></li>`).join('')}</ul><p class="small soft">Picks stay hidden until the deadline.</p>` : '';
      return html + roundsBlock() + '</div>';
    }
    if (!rows.length) return html + `<div class="note">No teams have been added yet.</div>${roundsBlock()}</div>`;

    const list = Scoring.ranked(rows, sortBy);
    const best = Object.fromEntries(config.rounds.map(r => [r.id, Math.max(...rows.map(x => x.rounds[r.id]))]));
    const th = (i, label, cls = '') => `<th class="n ${cls} ${sortBy === i ? 'sorted' : ''}" aria-sort="${sortBy === i ? 'descending' : 'none'}"><button type="button" data-sort="${i}">${label}</button></th>`;
    html += `<div class="board"><table class="scores"><thead><tr><th class="rk" aria-label="Place"></th><th>Team</th>
      ${config.rounds.map(r => th(r.id, `<abbr title="${esc(r.name)}" style="text-decoration:none">R${r.id}</abbr>`)).join('')}${th(0, 'Total', 'tot')}</tr></thead><tbody>
      ${list.map(({ rank, tied, row }) => `<tr><td class="rk">${any ? (tied ? 'T' : '') + rank : '–'}</td><td class="nm"><a href="${teamHref(row.name)}">${esc(row.name)}</a></td>
        ${config.rounds.map(r => { const v = row.rounds[r.id]; return `<td class="n">${!roundBegun(r.id) ? '<span class="none">–</span>' : v === best[r.id] && v > 0 ? `<span class="circ">${pts(v)}</span>` : pts(v)}</td>`; }).join('')}
        <td class="n tot">${pts(row.total)}</td></tr>`).join('')}</tbody></table></div>
      <p class="small soft">A red circle marks the best score in each round. Tap R1 to R4 to rank teams by one round. Season ties go to the team with more points from majors.</p>${liveNote()}`;
    return html + roundsBlock() + '</div>';
  }

  function roundsBlock() {
    return `<h2>The four rounds</h2><ul class="list">${D.config.rounds.map(r => {
      const evs = roundEvents(r.id), top = Scoring.ranked(D.rows, r.id).filter(x => x.rank === 1);
      const big = evs.filter(e => e.type === 'major' || e.type === 'elite').map(e => e.name).join(', ');
      const names = top.map(x => esc(x.row.name)).join(' and ');
      const status = locked() && D.rows.length && roundBegun(r.id) ? (roundDone(r.id) ? `Won by <b>${names}</b>` : `<b>${names}</b> leading`) : `${evs.length} events`;
      return `<li><a class="row" href="#/schedule" data-to="round-${r.id}"><span class="t">${esc(r.name)}</span><span>${esc(day(evs[0].start))} – ${esc(day(evs[evs.length - 1].end))}<br><span class="small soft">${esc(big)}</span></span><span class="r">${status}</span></a></li>`;
    }).join('')}</ul>`;
  }

  function viewTeam(name) {
    const r = D.rows.find(x => x.name === name);
    const back = '<p><a href="#/">Back to standings</a></p>';
    if (!r) return `<div class="wrap stackv">${back}<h1>Team not found</h1></div>`;
    if (!locked()) return `<div class="wrap stackv">${back}<h1>${esc(r.name)}</h1><p>${Scoring.isPending(r.entry) ? 'No picks yet. They are due' : 'This team is in. Picks stay hidden until'} ${esc(lockText())}.</p></div>`;
    const place = Scoring.ranked(D.rows, 0).find(x => x.row === r);
    const last = D.config.rounds.length;
    const gs = r.golfers.slice().sort((a, b) => b.points - a.points || (golfer(b.golfer).price || 0) - (golfer(a.golfer).price || 0));
    const when = g => (g.rounds.length === last ? '' : `, Round${g.rounds.length > 1 ? 's' : ''} ${g.rounds.length > 1 ? g.rounds[0] + '–' + g.rounds[g.rounds.length - 1] : g.rounds[0]} only`);
    const evs = D.events.filter(e => r.events[e.id] !== undefined).reverse();
    return `<div class="wrap stackv">${back}<h1>${esc(r.name)}</h1>
      <div class="facts"><div><b>${place.tied ? 'T' : ''}${place.rank}</b>of ${D.rows.length}</div><div><b>${pts(r.total)}</b>points</div><div><b>${pts(r.majors)}</b>from majors</div></div>
      <div class="board"><table><thead><tr><th>Golfer</th><th class="n">Starts</th><th class="n">Best</th><th class="n">Points</th></tr></thead><tbody>
      ${gs.map(g => { const best = g.events.slice().sort((a, b) => b.points - a.points)[0];
        return `<tr><td><a href="#/golfer/${esc(g.golfer)}"><b>${esc(golfer(g.golfer).name)}</b></a><br><span class="small soft">$${golfer(g.golfer).price ?? '?'}${when(g)}</span></td><td class="n">${g.events.length}</td><td class="n">${best && best.points ? esc(best.code) : '–'}</td><td class="n">${pts(g.points)}</td></tr>`; }).join('')}</tbody></table></div>
      ${(r.entry.swaps || []).length ? `<h2>Swaps</h2><ul class="list">${r.entry.swaps.map(w => `<li><div class="row"><span class="small soft">After R${w.afterRound}</span><span><b>${esc(golfer(w.in).name)}</b> in for ${esc(golfer(w.out).name)}</span></div></li>`).join('')}</ul>` : ''}
      ${evs.length ? `<h2>Event by event</h2><ul class="list">${evs.map(e => {
        const who = r.golfers.flatMap(g => g.events.filter(x => x.event === e.id && x.points).map(x => ({ g, x }))).sort((a, b) => b.x.points - a.x.points);
        return `<li><a class="row" href="#/event/${esc(e.id)}"><span class="small soft">${esc(day(e.start))}</span><span><span class="t">${esc(e.name)}</span><br><span class="small soft">${who.map(({ g, x }) => `${esc(golfer(g.golfer).name)} ${esc(x.code.replace('+', ''))}`).join(', ') || 'No points'}</span></span><span class="r"><b>${pts(r.events[e.id])}</b></span></a></li>`; }).join('')}</ul>` : ''}</div>`;
  }

  function viewSchedule() {
    const next = nextEvent();
    return `<div class="wrap stackv"><h1>Schedule</h1><p class="soft">Bigger events multiply the points. Tap a finished event for results.</p>
      ${D.config.rounds.map(r => `<div class="roundhead" id="round-${r.id}"><h2>${esc(r.name)}</h2><span class="soft">${roundEvents(r.id).filter(isDone).length} of ${roundEvents(r.id).length} played</span></div>
      <ul class="list" style="margin-top:0">${roundEvents(r.id).map(e => {
        const res = D.results[e.id], live = D.live[e.id];
        const win = res && !live && Object.keys(res.golfers).filter(id => res.golfers[id] === '1').map(id => golfer(id).name).filter(n => n !== 'Unknown golfer').join(' / ');
        const right = live ? `<span class="live">${live.state === 'final' ? 'Finished' : 'Live'}</span>` : res ? (res.canceled ? 'Canceled' : win ? esc(win) : 'Final') : e === next ? '<b>Next</b>' : '';
        const inner = `<span class="small soft">${esc(day(e.start))}</span><span><span class="t">${esc(e.name)}</span> ${typeTag(e.type)}</span><span class="r">${right}</span>`;
        return `<li>${res ? `<a class="row" href="#/event/${esc(e.id)}">${inner}</a>` : `<div class="row">${inner}</div>`}</li>`; }).join('')}</ul>`).join('')}</div>`;
  }

  function viewEvent(id) {
    const e = D.events.find(x => x.id === id), res = D.results[id];
    const back = '<p><a href="#/schedule">Back to schedule</a></p>';
    if (!e) return `<div class="wrap stackv">${back}<h1>Event not found</h1></div>`;
    let html = `<div class="wrap stackv">${back}<h1>${esc(e.name)}</h1><p>${esc(span(e))}, ${esc(D.config.rounds[e.round - 1].name)} ${typeTag(e.type)}</p>`;
    if (!res) return html + '<p>Results show here once it starts.</p></div>';
    if (res.canceled) return html + '<p>This event was canceled, so nobody scored.</p></div>';
    if (D.live[id]) html += liveNote();
    const teams = D.rows.map(r => ({ r, p: r.events[id] || 0 })).sort((a, b) => b.p - a.p || a.r.name.localeCompare(b.r.name));
    if (locked() && teams.length) html += `<h2>Team points</h2><div class="board"><table><tbody>${teams.map(({ r, p }) => {
      const who = r.golfers.flatMap(g => g.events.filter(x => x.event === id)).length;
      return `<tr><td><a href="${teamHref(r.name)}"><b>${esc(r.name)}</b></a><br><span class="small soft">${who} golfer${who === 1 ? '' : 's'} played</span></td><td class="n">${pts(p)}</td></tr>`; }).join('')}</tbody></table></div>`;
    const place = c => { const m = /^T?(\d+)$/.exec(c); return m ? Number(m[1]) : c.endsWith('+') ? 900 : 999; };
    const field = Object.entries(res.golfers).filter(([g]) => D.golferById[g]).map(([g, c]) => ({ g, c, p: Scoring.eventPoints(c, e.type, D.config) }))
      .sort((a, b) => place(a.c) - place(b.c) || golfer(a.g).name.localeCompare(golfer(b.g).name));
    return html + `<h2>Golfers</h2><p class="small soft">Golfers from our price list who played.</p><div class="board"><table><thead><tr><th>Golfer</th><th>Finish</th><th class="n">Points</th></tr></thead><tbody>
      ${field.map(x => `<tr><td><a href="#/golfer/${esc(x.g)}">${esc(golfer(x.g).name)}</a>${(D.owners[x.g] || []).length ? `<br><span class="small soft">${D.owners[x.g].map(esc).join(', ')}</span>` : ''}</td><td>${esc(D.live[id] && x.c === '1' ? 'Leading' : codeText(x.c))}</td><td class="n">${pts(x.p)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ø/g, 'o').replace(/Ø/g, 'O').toLowerCase();
  const about = g => [g.rank ? `World rank ${g.rank}` : 'Unranked', g.rookie ? 'rookie' : '', g.few ? 'mostly majors' : ''].filter(Boolean).join(', ');
  function golferTable() {
    const any = Object.keys(D.results).length > 0;
    const points = g => (any ? (D.totals[g.id] || { points: 0 }).points : g.lastPoints);
    const starts = g => (any ? (D.totals[g.id] || { starts: 0 }).starts : g.lastStarts);
    const sort = golferView.sort || (any ? 'points' : 'price');
    const by = { price: (a, b) => b.price - a.price, points: (a, b) => points(b) - points(a), value: (a, b) => points(b) / b.price - points(a) / a.price, name: (a, b) => a.name.localeCompare(b.name) }[sort];
    const list = D.golfers.filter(g => plain(g.name).includes(plain(golferView.q.trim()))).sort((a, b) => by(a, b) || b.price - a.price || (a.rank || 999) - (b.rank || 999));
    if (!list.length) return '<div class="note">No golfers match. Try a shorter name.</div>';
    const y = any ? '' : D.config.season - 1 + ' ';
    return `<div class="board"><table><thead><tr><th>Golfer</th>${locked() ? '<th class="n">Teams</th>' : ''}<th class="n">${y}starts</th><th class="n">${y}pts</th><th class="n">Price</th></tr></thead><tbody>
      ${list.map(g => `<tr><td><a href="#/golfer/${esc(g.id)}"><b>${esc(g.name)}</b></a><br><span class="small soft">${esc(about(g))}</span></td>${locked() ? `<td class="n">${(D.owners[g.id] || []).length}</td>` : ''}<td class="n">${starts(g)}</td><td class="n">${pts(points(g))}</td><td class="n">$${g.price}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const SORTS = { price: 'Price', points: 'Points', value: 'Points per $', name: 'Name' };
  const sortOptions = now => Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === now ? 'selected' : ''}>By ${v[0].toLowerCase() + v.slice(1)}</option>`).join('');
  const priceNote = () => (D.config.pricesFinal ? '' : 'Prices will be set from the January 4 world ranking, so some may still move. ');
  function viewGolfers() {
    const any = Object.keys(D.results).length > 0;
    return `<div class="wrap stackv"><h1>Golfers</h1>
      <p class="soft">${priceNote()}${any ? '' : `Points show what each golfer would have scored in ${D.config.season - 1} under our rules.`}</p>
      <div class="filters"><input id="gq" type="search" placeholder="Find a golfer" aria-label="Find a golfer" value="${esc(golferView.q)}">
      <select id="gt" aria-label="Sort by" title="Sort by">${sortOptions(golferView.sort || (any ? 'points' : 'price'))}</select></div>
      <div id="gl">${golferTable()}</div></div>`;
  }

  function viewGolfer(id) {
    const g = golfer(id), t = D.totals[id];
    const own = D.owners[id] || [];
    return `<div class="wrap stackv"><p><a href="#/golfers">Back to golfers</a></p><h1>${esc(g.name)}</h1>
      <p>${g.price ? `<b>$${g.price}</b>. ${esc(about(g))}` : 'Not on our price list'}${locked() ? `. ${own.length ? 'On ' + own.map(n => `<a href="${teamHref(n)}">${esc(n)}</a>`).join(', ') : 'Not on any team'}.` : ''}</p>
      ${t ? `<div class="facts"><div><b>${pts(t.points)}</b>points</div><div><b>${t.wins}</b>win${t.wins === 1 ? '' : 's'}</div><div><b>${t.top10}</b>top 10s in ${t.starts} start${t.starts === 1 ? '' : 's'}</div></div>
      <ul class="list">${t.events.slice().reverse().map(x => { const e = D.events.find(y => y.id === x.event);
        return `<li><a class="row" href="#/event/${esc(e.id)}"><span class="small soft">${esc(day(e.start))}</span><span><span class="t">${esc(e.name)}</span> ${typeTag(e.type)}<br><span class="small soft">${esc(D.live[e.id] && x.code === '1' ? 'Leading' : codeText(x.code))}</span></span><span class="r"><b>${pts(x.points)}</b></span></a></li>`; }).join('')}</ul>`
        : `<div class="note">No starts yet this season.${g.lastStarts ? ` In ${D.config.season - 1}, this golfer would have scored ${pts(g.lastPoints)} points in ${g.lastStarts} starts under our rules.` : ''}</div>`}</div>`;
  }

  // ---------- Pick sheet ----------
  const KEY = 'golfpickem-team';
  let team = { name: '', picks: [] };
  try { team = Object.assign(team, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* no storage */ }
  let pickView = { q: '', sort: 'price', fits: false };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(team)); } catch (e) { /* no storage */ } };
  const spent = () => Scoring.cost(team.picks, D.golferById);
  const left = () => D.config.budget - spent();
  const spotsLeft = () => D.config.rosterSize - team.picks.length;
  // Most you can pay for the next golfer and still fill every other spot at the lowest price.
  const maxNext = () => left() - (spotsLeft() - 1) * D.config.pricing.minPrice;
  const ready = () => team.name.trim() && !Scoring.validateEntry({ picks: team.picks }, D.golferById, D.config).length;
  function pickText() {
    return [`Golf Pick'em ${D.config.season}`, `Team: ${team.name.trim()}`, `Golfers: ${team.picks.map(id => D.golferById[id].name).join(', ')}`, `Spent: $${spent()} of $${D.config.budget}`].join('\n');
  }
  function options() {
    const by = { price: (a, b) => b.price - a.price, points: (a, b) => b.lastPoints - a.lastPoints, value: (a, b) => b.lastPoints / b.price - a.lastPoints / a.price, name: (a, b) => a.name.localeCompare(b.name) }[pickView.sort];
    const can = g => spotsLeft() > 0 && g.price <= maxNext();
    const list = D.golfers.filter(g => plain(g.name).includes(plain(pickView.q.trim())) && (!pickView.fits || team.picks.includes(g.id) || can(g))).sort((a, b) => by(a, b) || b.price - a.price || (a.rank || 999) - (b.rank || 999));
    if (!list.length) return '<p style="padding:14px">No golfers match. Clear the search or show every price.</p>';
    return list.map(g => {
      const sel = team.picks.includes(g.id), off = !sel && !can(g);
      return `<label class="opt ${sel ? 'sel' : ''} ${off ? 'off' : ''}"><input type="checkbox" data-golfer="${esc(g.id)}" ${sel ? 'checked' : ''} ${off ? 'disabled' : ''}>
        <span>${esc(g.name)}<span class="sub">${esc(about(g))}. ${pts(g.lastPoints)} pts in ${g.lastStarts} start${g.lastStarts === 1 ? '' : 's'}</span></span><b class="price">$${g.price}</b></label>`;
    }).join('');
  }
  const spots = () => Array.from({ length: D.config.rosterSize }, (_, i) => {
    const g = D.golferById[team.picks[i]];
    return g ? `<li><span>${esc(g.name)}</span><b class="price">$${g.price}</b><button type="button" data-drop="${esc(g.id)}" aria-label="Remove ${esc(g.name)}">×</button></li>` : `<li class="soft">Spot ${i + 1}</li>`;
  }).join('');
  function viewPick() {
    if (locked()) return `<div class="wrap stackv"><h1>Picks are closed</h1><p>Teams locked before the first event. You can make one swap at each break between rounds. See the <a href="#/rules">rules</a>.</p></div>`;
    team.picks = team.picks.filter(id => D.golferById[id]);
    return `<div class="wrap stackv" style="padding-bottom:0"><h1>Pick your team</h1>
      <p>Choose ${D.config.rosterSize} golfers for $${D.config.budget} or less by ${esc(lockText())}. Then copy your picks and send them to Will.</p>
      <ol class="spots" id="spots"></ol>
      ${D.config.pricesFinal ? '' : `<div class="note small">${priceNote()}Check your team again after that.</div>`}
      <div class="filters"><input id="pq" type="search" placeholder="Find a golfer" aria-label="Find a golfer" value="${esc(pickView.q)}"><select id="ps" aria-label="Sort by" title="Sort by">${sortOptions(pickView.sort)}</select></div>
      <label class="check"><input type="checkbox" id="pf" ${pickView.fits ? 'checked' : ''}> Only show golfers I can still afford</label>
      <p class="small soft">Points and starts are from ${D.config.season - 1}, scored under our rules. "Mostly majors" means the golfer isn't expected to play a full PGA Tour schedule.</p>
      <div class="opts" id="opts"></div></div>
      <div class="bar"><div class="in"><div><b id="pc"></b> <span class="small" id="pm" role="status"></span></div>
        <input id="pn" placeholder="Your name" aria-label="Your name" autocomplete="name" maxlength="30" value="${esc(team.name)}"><button class="btn flag" id="copy" type="button">Copy picks</button></div></div>`;
  }
  function pickStatus(list = true) {
    if (!$('pc')) return;
    if (list) { $('spots').innerHTML = spots(); $('opts').innerHTML = options(); }
    const over = left() < 0;
    $('pc').textContent = `${team.picks.length} of ${D.config.rosterSize}, ${over ? `$${-left()} over` : `$${left()} left`}`;
    $('pm').textContent = over ? 'Remove a golfer to get under budget' : ready() ? 'Ready to send' : spotsLeft() ? `Up to $${maxNext()} for the next one` : 'Add your name';
    $('copy').disabled = !ready();
  }
  function togglePick(id, on) {
    team.picks = team.picks.filter(x => x !== id);
    if (on && spotsLeft() > 0) team.picks.push(id);
    save();
    pickStatus();
    const again = $app.querySelector(`input[data-golfer="${id}"]`);
    if (again) again.focus({ preventScroll: true });
  }
  async function copyPicks() {
    const text = pickText();
    try { await navigator.clipboard.writeText(text); $('pm').textContent = 'Copied. Paste it in a message to Will.'; }
    catch (e) {
      const t = document.createElement('textarea');
      t.value = text; document.body.appendChild(t); t.select();
      const ok = document.execCommand('copy'); t.remove();
      $('pm').textContent = ok ? 'Copied. Paste it in a message to Will.' : 'Copy failed. Take a screenshot instead.';
    }
  }

  function viewRules() {
    const c = D.config, types = Object.values(c.eventTypes), winBase = c.finishPoints[0].points;
    return `<div class="wrap stackv rules"><h1>Rules</h1>
      <p>Pick ${c.rosterSize} golfers before the season with a budget of $${c.budget}. They earn points at all ${D.events.length} events, and the highest total after the TOUR Championship wins.</p>
      <h2>Picks</h2>
      <ul><li>Any ${c.rosterSize} golfers from the <a href="#/golfers">price list</a> whose prices add up to $${c.budget} or less.</li><li>Two teams can pick the same golfer.</li><li>Picks are due ${esc(lockText())}.</li></ul>
      <h2>Prices</h2><p>Each golfer's price is $1 for every ${c.pricing.pointsPerDollar} points we project them to score, with a $${c.pricing.minPrice} minimum. The projection is the average of two numbers: their ${c.season - 1} points under these rules, and what their world rank suggests.</p>
      <ul><li>Golfers with a full 2027 schedule but few ${c.season - 1} starts, such as rookies, are priced on world rank alone.</li><li>Golfers not expected to play a full PGA Tour schedule cost less, because they have fewer chances to score.</li><li>Prices are set from the January 4 world ranking and stay fixed all season.</li></ul>
      <h2>Points</h2><div class="board"><table><thead><tr><th>Finish</th><th class="n">Points</th></tr></thead><tbody>${c.finishPoints.map(f => `<tr><td>${esc(f.label)}</td><td class="n">${f.points}</td></tr>`).join('')}<tr><td>Made the cut</td><td class="n">${c.madeCutPoints}</td></tr></tbody></table></div>
      <p>A golfer scores once per event, for their best line. Ties count as the better place, so a tie for 5th is a top 5.</p>
      <h2>Bigger events, bigger points</h2><div class="board"><table><thead><tr><th>Event</th><th class="n">Points</th><th class="n">A win</th></tr></thead><tbody>${types.map(t => `<tr><td>${esc(t.label)}</td><td class="n">×${t.multiplier}</td><td class="n">${pts(winBase * t.multiplier + t.winBonus)}</td></tr>`).join('')}</tbody></table></div>
      <p>Winning a major includes a ${c.eventTypes.major.winBonus} point bonus. Winning The Players or the TOUR Championship includes ${c.eventTypes.elite.winBonus}.</p>
      <ul><li>Where there is no cut, finishing the event earns the made-the-cut points.</li><li>A golfer who withdraws after making the cut keeps those points.</li><li>At the Zurich Classic team event, both partners score their team's finish.</li><li>Fall events after the TOUR Championship don't count.</li></ul>
      <h2>Four rounds</h2><p>The season splits into four rounds, like a tournament. Each round has its own winner, and all four add up to the season total. If teams tie for the season, the one with more points from majors wins.</p>
      <h2>Swaps</h2><p>You can swap one golfer at each break between rounds, so three in total. Send yours to Will before the next round's first event starts.</p>
      <ul>${c.rounds.slice(1).map(r => `<li>Before ${esc(r.name)}: by the night of ${esc(day(new Date(new Date(roundEvents(r.id)[0].start + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10), { month: 'long', day: 'numeric' }))}</li>`).join('')}</ul>
      <ul><li>Your team must still fit the $${c.budget} budget at the original prices. Anything you left unspent counts.</li><li>Points already earned stay with your team.</li><li>Unused swaps don't carry over.</li></ul></div>`;
  }

  // ---------- Routing ----------
  function render() {
    const [route = '', arg = ''] = location.hash.replace(/^#\/?/, '').split('/').map(x => { try { return decodeURIComponent(x); } catch (e) { return x; } });
    const views = { '': viewStandings, team: viewTeam, schedule: viewSchedule, event: viewEvent, golfers: viewGolfers, golfer: viewGolfer, pick: viewPick, rules: viewRules };
    $app.innerHTML = (views[route] || viewStandings)(arg);
    const tab = { team: '', event: 'schedule', golfer: 'golfers' }[route] ?? route;
    document.querySelectorAll('#nav a').forEach(a => { a.classList.toggle('on', a.dataset.route === tab); if (a.dataset.route === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    lastRoute = route;
    pickStatus();
  }
  window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
  $app.addEventListener('click', e => {
    const sort = e.target.closest('[data-sort]'), to = e.target.closest('[data-to]');
    const drop = e.target.closest('[data-drop]');
    if (drop) togglePick(drop.dataset.drop, false);
    if (sort) { sortBy = Number(sort.dataset.sort); render(); $app.querySelector(`[data-sort="${sortBy}"]`).focus({ preventScroll: true }); }
    if (to) setTimeout(() => { const el = $(to.dataset.to); if (el) el.scrollIntoView(); }, 0);
    if (e.target.id === 'copy') copyPicks();
  });
  $app.addEventListener('change', e => {
    if (e.target.dataset.golfer) togglePick(e.target.dataset.golfer, e.target.checked);
    if (e.target.id === 'ps') { pickView.sort = e.target.value; pickStatus(); }
    if (e.target.id === 'pf') { pickView.fits = e.target.checked; pickStatus(); }
    if (e.target.id === 'gt') { golferView.sort = e.target.value; $('gl').innerHTML = golferTable(); }
  });
  $app.addEventListener('input', e => {
    if (e.target.id === 'gq') { golferView.q = e.target.value; $('gl').innerHTML = golferTable(); }
    if (e.target.id === 'pn') { team.name = e.target.value; save(); pickStatus(false); }
    if (e.target.id === 'pq') { pickView.q = e.target.value; pickStatus(); }
  });

  load().then(() => {
    if (D.issues.length) { $('issues').hidden = false; $('issues').innerHTML = `<b>These teams need a fix</b><ul>${D.issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`; }
    if (PREVIEW) { $('preview').hidden = false; $('preview').innerHTML = `Sample teams scored on real ${esc(D.config.season)} results. <a href="./">Back to the real site</a>`; }
    $('footer').textContent = PREVIEW ? 'Results from ESPN.' : D.config.lastUpdated ? `Results from ESPN. Last saved ${new Date(D.config.lastUpdated).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.` : 'Results from ESPN, updated automatically during the season.';
    render();
    if (!PREVIEW) poll();
  }).catch(err => {
    console.error(err);
    $app.innerHTML = `<div class="wrap stackv"><h1>The site couldn't load its data</h1><p>Check your connection and reload the page.</p></div>`;
  });
})();
