/* Travel ideas: the 6 best round trips abroad in the next 30 days, one country each before a second city. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const deal = (dest, pp, out = '2026-12-20', back = '2026-12-24') => ({ origin: 'NUE', dest, pp, cur: 'EUR', outDep: out + 'T08:00', inDep: back + 'T18:00' });

test('cheapest first, one per country first, home country left out', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  const list = IDEAS.pick([
    deal('BCN', 60), deal('MAD', 40), deal('AGP', 50),        // Spain: only the cheapest (MAD) at first
    deal('RAK', 70), deal('BEY', 120), deal('FCO', 90),
    deal('ATH', 100), deal('LIS', 110), deal('BER', 10),      // Berlin: same country as Nürnberg
  ], 'NUE');
  assert.deepStrictEqual(Array.from(list, d => d.dest), ['MAD', 'RAK', 'FCO', 'ATH', 'LIS', 'BEY']);
  assert.equal(new Set(list.map(d => d.cc)).size, 6);
});

test('a second city of a country fills in when there are too few countries', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  const list = IDEAS.pick([deal('MAD', 40), deal('BCN', 60), deal('AGP', 55), deal('RAK', 70)], 'NUE');
  assert.deepStrictEqual(Array.from(list, d => d.dest), ['MAD', 'AGP', 'RAK']);   // at most 2 per country
});

test('one-way, too short, too long and broken fares are skipped; cheapest per city wins', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  const list = IDEAS.pick([
    { ...deal('RAK', 30), inDep: null },                       // one way
    deal('FCO', 20, '2026-12-20', '2026-12-21'),               // 1 night
    deal('ATH', 20, '2026-12-01', '2026-12-20'),               // 19 nights
    deal('LIS', NaN), deal('XXX', 5), null,
    deal('BCN', 80), deal('BCN', 65, '2026-12-21', '2026-12-25'),
  ], 'NUE');
  assert.equal(list.length, 1);
  assert.equal(list[0].dest, 'BCN'); assert.equal(list[0].pp, 65); assert.equal(list[0].nights, 4);
});

test('the window covers the next 30 days and See flights opens that trip', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  assert.deepStrictEqual({ ...IDEAS.window(new Date(2026, 11, 12)) },
    { outFrom: '2026-12-13', outTo: '2027-01-09', inFrom: '2026-12-15', inTo: '2027-01-11', minN: 2, maxN: 7 });
  assert.equal(IDEAS.flightsUrl(deal('RAK', 70)), 'index.html?from=NUE&to=RAK&start=2026-12-20&end=2026-12-24&trip=rt');
});

test('the quick choices: leave and be back within days 1–7, 7–15 or 15–30, any trip length', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  const t = new Date(2026, 11, 12), w = k => ({ ...IDEAS.window(t, { k }) });
  assert.deepStrictEqual(w('7'), { outFrom: '2026-12-13', outTo: '2026-12-18', inFrom: '2026-12-14', inTo: '2026-12-19', minN: 1, maxN: 6 });
  assert.deepStrictEqual(w('7-15'), { outFrom: '2026-12-19', outTo: '2026-12-26', inFrom: '2026-12-20', inTo: '2026-12-27', minN: 1, maxN: 8 });
  assert.deepStrictEqual(w('15-30'), { outFrom: '2026-12-27', outTo: '2027-01-10', inFrom: '2026-12-28', inTo: '2027-01-11', minN: 1, maxN: 15 });
  assert.deepStrictEqual(w('30'), { ...IDEAS.window(t) });                              // the default: as before
  assert.deepStrictEqual(w('nonsense'), { ...IDEAS.window(t) });
});

test('own dates 20–30 Dec: any round trip inside them, whatever the day or length', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  const w = IDEAS.window(new Date(2026, 11, 12), { k: 'dates', start: '2026-12-20', end: '2026-12-30' });
  assert.deepStrictEqual({ ...w }, { outFrom: '2026-12-20', outTo: '2026-12-29', inFrom: '2026-12-21', inTo: '2026-12-30', minN: 1, maxN: 10 });
  const list = IDEAS.pick([
    deal('FCO', 20, '2026-12-20', '2026-12-21'),               // 1 night: kept
    deal('ATH', 30, '2026-12-21', '2026-12-30'),               // 9 nights, back on the last day: kept
    deal('LIS', 10, '2026-12-25', '2026-12-31'),               // back after the window
    deal('BCN', 10, '2026-12-19', '2026-12-24'),               // leaves before the window
  ], 'NUE', w);
  assert.deepStrictEqual(Array.from(list, d => d.dest), ['FCO', 'ATH']);
  assert.deepStrictEqual(Array.from(list, d => d.nights), [1, 9]);
});

test('own dates are checked; old ones move up to tomorrow or fall back to the next 30 days', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  const t = new Date(2026, 11, 12), chk = (s, e) => IDEAS.checkDates(s, e, t);
  assert.equal(chk('2026-12-20', '2026-12-30'), '');
  assert.equal(chk('2026-12-13', '2027-01-12'), '');                                    // 30 nights: the most
  assert.match(chk('', '2026-12-30'), /both dates/i);
  assert.match(chk('2026-12-12', '2026-12-20'), /tomorrow/i);                            // today is too late to fly
  assert.match(chk('2026-12-20', '2026-12-20'), /after/i);
  assert.match(chk('2026-12-20', '2026-12-18'), /after/i);
  assert.match(chk('2026-12-13', '2027-01-13'), /30 days/i);
  assert.match(chk('2027-12-10', '2027-12-15'), /within a year/i);
  // saved dates that are partly past: leave from tomorrow on
  assert.equal(IDEAS.window(t, { k: 'dates', start: '2026-12-01', end: '2026-12-20' }).outFrom, '2026-12-13');
  // wholly past or broken: the default 30 days
  for (const bad of [{ k: 'dates', start: '2026-12-01', end: '2026-12-13' }, { k: 'dates', start: 'x', end: '' }, { k: 'dates' }])
    assert.deepStrictEqual({ ...IDEAS.window(t, bad) }, { ...IDEAS.window(t) });
});

test('the choice is remembered; a broken saved choice gives the next 30 days', () => {
  const m = new Map(), localStorage = { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js', { localStorage });
  assert.deepStrictEqual({ ...IDEAS.when() }, { k: '30' });
  IDEAS.setWhen({ k: '7-15' }); assert.deepStrictEqual({ ...IDEAS.when() }, { k: '7-15' });
  IDEAS.setWhen({ k: 'dates', start: '2026-12-20', end: '2026-12-30' });
  assert.deepStrictEqual({ ...IDEAS.when() }, { k: 'dates', start: '2026-12-20', end: '2026-12-30' });
  const t = new Date(2026, 11, 12);
  assert.deepStrictEqual({ ...IDEAS.current(t) }, { k: 'dates', start: '2026-12-20', end: '2026-12-30' });
  IDEAS.setWhen({ k: 'dates', start: '2026-12-01', end: '2026-12-20' });                // begun: from tomorrow
  assert.deepStrictEqual({ ...IDEAS.current(t) }, { k: 'dates', start: '2026-12-13', end: '2026-12-20' });
  IDEAS.setWhen({ k: 'dates', start: '2026-12-01', end: '2026-12-05' });                // over: the default
  assert.deepStrictEqual({ ...IDEAS.current(t) }, { k: '30' });
  m.set('heybe.ideas.when', '{"k":"weird"}'); assert.deepStrictEqual({ ...IDEAS.when() }, { k: '30' });
  m.set('heybe.ideas.when', '{"k":"toString"}'); assert.deepStrictEqual({ ...IDEAS.when() }, { k: '30' });
  m.set('heybe.ideas.when', 'not json'); assert.deepStrictEqual({ ...IDEAS.when() }, { k: '30' });
});

test('the info line names the chosen window', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  const t = new Date(2026, 11, 12);
  assert.match(IDEAS.describe(IDEAS.window(t)), /2–7 nights/);
  assert.match(IDEAS.describe(IDEAS.window(t, { k: 'dates', start: '2026-12-20', end: '2026-12-30' })), /20 Dec.*30 Dec.*any length/);
});

/* offline (Ryanair cannot be reached) the page said "No round trips found … try other days": a wrong hint */
const fakeFetch = ryanair => async url => {
  if (String(url).includes('ryanair.com')) { if (!ryanair) throw new TypeError('Failed to fetch'); return { ok: true, status: 200, json: async () => ryanair }; }
  return { ok: true, status: 200, json: async () => ({}) };                     // the local server: no other source on
};

test('Ryanair cannot be reached and nothing else came: prices could not load, not "no round trips"', async () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js', { fetch: fakeFetch(null) });
  await assert.rejects(IDEAS.find('NUE', IDEAS.window(new Date(2026, 11, 12), { k: '7' })), /Could not load prices/);
});

test('Ryanair answers with no fares: that is a real "nothing found"', async () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js', { fetch: fakeFetch({ fares: [] }) });
  assert.equal((await IDEAS.find('NUE', IDEAS.window(new Date(2026, 11, 12), { k: '7' }))).length, 0);
});

test('the home airport defaults to Nürnberg', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  assert.equal(IDEAS.from(), 'NUE');
});
