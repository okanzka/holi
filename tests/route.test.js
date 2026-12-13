/* Build a route: home → stops in the user's order (a city, a country or 🌍 Anywhere) → back to home, anywhere or another city. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const ok = data => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
const row = (o, d, day, price) => ({ origin: o, destination: d, departure_at: `2027-01-${day}T10:00:00+01:00`, price, airline: 'PC', flight_number: '1', transfers: 0 });
/* rows: every flight out of a city (one-way search); days: 'A>B' -> {day: price} (daily fares of one pair) */
function fakeFetch(rows, days, asked = []){
  return url => { const u = new URL(url), q = u.searchParams;
    if (url.includes('ryanair')) return ok(url.includes('cheapestPerDay') ? { outbound: { fares: [] } } : { fares: [] });
    if (u.pathname === '/tp/health') return ok({ token: true });
    if (u.pathname.endsWith('/prices_for_dates') && !q.get('departure_at').slice(8)) return ok({ success: true, data: rows[q.get('origin')] || [] });
    if (u.pathname.endsWith('/grouped_prices')) { const k = q.get('origin') + '>' + q.get('destination'); asked.push(k);
      return ok({ success: true, data: Object.fromEntries(Object.entries(days[k] || {}).map(([d, p]) => [`2027-01-${d}`,
        { price: p, airline: 'U2', flight_number: '2', departure_at: `2027-01-${d}T08:00:00+01:00`, transfers: 0 }])) }); }
    return ok({ success: true, data: [] }); };
}
const opts = { from: 'NUE', outFrom: '2027-01-01', outTo: '2027-01-03', latest: '2027-01-14', minN: 3, maxN: 3, currency: 'EUR' };

test('Nuremberg → Mallorca → Malta → Anywhere → Nuremberg: fixed stops in order, the fares pick the open one', async () => {
  const rows = { NUE: [row('NUE', 'FCO', '02', 40)], MLA: [row('MLA', 'FCO', '08', 20), row('MLA', 'BCN', '08', 10)] };
  const days = { 'NUE>PMI': { '02': 50 }, 'PMI>MLA': { '05': 30 }, 'FCO>NUE': { 11: 40 } };
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch(rows, days), URL });
  const r = await MULTI.route({ ...opts, stops: ['PMI', 'MLA', 'ANY'] });
  assert.strictEqual(r.itineraries.length, 1, r.note);
  const it = r.itineraries[0];
  assert.deepStrictEqual(Array.from(it.legs, l => l.to), ['PMI', 'MLA', 'FCO', 'NUE']);   // Barcelona has no flight to Nuremberg
  assert.deepStrictEqual(Array.from(it.nights), [3, 3, 3]);
  assert.strictEqual(it.total, 140);
  assert.strictEqual(it.end, '2027-01-11');
});

test('last flight to 🌍 Anywhere: the cheapest place from the last stop, no flight home looked up', async () => {
  const rows = { PMI: [row('PMI', 'BCN', '05', 25), row('PMI', 'LIS', '05', 35)] };
  const asked = [];
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch(rows, { 'NUE>PMI': { '02': 50 } }, asked), URL });
  const r = await MULTI.route({ ...opts, stops: ['PMI'], end: 'ANY' });
  assert.deepStrictEqual(Array.from(r.itineraries[0].legs, l => l.to), ['PMI', 'BCN']);
  assert.strictEqual(r.itineraries[0].total, 75);
  assert.ok(!asked.includes('PMI>NUE'));
});

test('a country stop keeps only cities in that country, and the last flight can go to another city', async () => {
  const rows = { NUE: [row('NUE', 'FCO', '02', 40), row('NUE', 'BCN', '02', 10)], VIE: [row('VIE', 'FCO', '02', 1)] };
  const days = { 'FCO>VIE': { '05': 30 } };
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch(rows, days), URL });
  const r = await MULTI.route({ ...opts, stops: ['C:IT'], end: 'VIE' });
  assert.deepStrictEqual(Array.from(r.itineraries[0].legs, l => l.to), ['FCO', 'VIE']);
  assert.strictEqual(r.itineraries[0].total, 70);
});

test('no flight for a stop says which stop', async () => {
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch({}, { 'NUE>PMI': { '02': 50 } }), URL });
  const r = await MULTI.route({ ...opts, stops: ['PMI', 'MLA'] });
  assert.strictEqual(r.itineraries.length, 0);
  assert.match(r.note, /Malta.*stop 2/);
});

test('any order: Malta then Mallorca has no flight, so the cheapest order flies Mallorca first', async () => {
  const days = { 'NUE>PMI': { '02': 50 }, 'PMI>MLA': { '05': 30 }, 'MLA>NUE': { '08': 40 }, 'NUE>MLA': { '02': 20 } };
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch({}, days), URL });
  assert.strictEqual((await MULTI.route({ ...opts, stops: ['MLA', 'PMI'] })).itineraries.length, 0);   // MLA→PMI and PMI→NUE don't fly
  const r = await MULTI.route({ ...opts, stops: ['MLA', 'PMI'], anyOrder: true });
  assert.deepStrictEqual(Array.from(r.itineraries[0].legs, l => l.to), ['PMI', 'MLA', 'NUE']);
  assert.strictEqual(r.itineraries[0].total, 120);
});

test('nights per city: 5 in Mallorca, 2 in Malta, and they move with their city in any order', async () => {
  const days = { 'NUE>PMI': { '02': 50 }, 'PMI>MLA': { '05': 9, '07': 30 }, 'MLA>NUE': { '09': 40, 10: 1 }, 'NUE>MLA': {} };
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch({}, days), URL });
  const r = await MULTI.route({ ...opts, minN: 3, maxN: 3, stops: ['PMI', 'MLA'], nights: [5, 2] });
  const it = r.itineraries[0];
  assert.deepStrictEqual(Array.from(it.legs, l => l.dep.slice(8, 10)), ['02', '07', '09']);   // not the cheaper 05 and 10
  assert.deepStrictEqual(Array.from(it.nights), [5, 2]);
  const a = await MULTI.route({ ...opts, stops: ['MLA', 'PMI'], nights: [2, 5], anyOrder: true });
  assert.deepStrictEqual(Array.from(a.itineraries[0].nights), [5, 2]);
  const none = await MULTI.route({ ...opts, stops: ['PMI', 'MLA'], nights: [4, 2] });
  assert.match(none.note, /other nights/);
});

test('the Build a route tab starts with two Anywhere stops and flies home', () => {
  const store = {};
  const { TABS } = load('airports.js', 'common.js', { localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } } });
  const p = TABS.patch('route');
  assert.deepStrictEqual(Array.from(p.routeStops), ['ANY', 'ANY']);
  assert.strictEqual(p.routeEnd, null);
  assert.ok(TABS.KEYS.includes('routeStops') && TABS.KEYS.includes('routeEnd'));
});
