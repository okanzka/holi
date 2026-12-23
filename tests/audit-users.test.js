/* Bugs found by the 20-user test (Dec 2026), each as a small test. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
process.env.NO_GFREE = '1';                                             // these test the SerpApi path: free Google Flights off
const { flightLive } = require('../server.js');

const store = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };

test('a round trip over two months never asks for a return month before the departure month', async () => {
  const { TP } = load('airports.js', 'common.js', { localStorage: store() });
  const asked = [];
  TP.get = async (p, q) => { asked.push([q.departure_at, q.return_at]);
    if (q.return_at < q.departure_at.slice(0, 7)) throw new Error('400');            // what Travelpayouts does
    return q.departure_at === '2026-12' && q.return_at === '2027-01' ? [{ origin: 'NUE', destination: 'AYT', departure_at: '2026-12-28T10:00:00', return_at: '2027-01-04T10:00:00', price: 90, airline: 'PC' }] : []; };
  const r = await TP.roundTrips({ from: 'NUE', outFrom: '2026-12-28', outTo: '2027-01-03', inFrom: '2026-12-30', inTo: '2027-01-08', currency: 'EUR' });
  assert.deepStrictEqual(Array.from(r, x => x.airline), ['PC']);
  assert.ok(asked.every(([d, m]) => m >= d.slice(0, 7)), JSON.stringify(asked));
});

test('a link with only a start date keeps the trip length; an end before the start is never kept', () => {
  const { H } = load('airports.js', 'common.js', { localStorage: store() });
  const trip = { start: '2027-01-16', end: '2027-01-23' };
  assert.strictEqual(H.fixDates({ start: '2027-06-10' }, trip).end, '2027-06-17');
  assert.strictEqual(H.fixDates({ start: '2027-06-10', end: '2027-06-01' }, trip).end, '2027-06-17');
  assert.strictEqual(H.fixDates({ start: '2027-06-10', end: '2027-06-12' }, trip).end, '2027-06-12');
  assert.ok(!('end' in H.fixDates({ end: '2027-01-02' }, trip)));
  assert.strictEqual(H.fixDates({ end: '2027-01-30' }, trip).end, '2027-01-30');
});

test('a count is written with the right word', () => {
  const { H } = load('airports.js', 'common.js', { localStorage: store() });
  assert.strictEqual(H.count(1, 'night'), '1 night');
  assert.strictEqual(H.count(2, 'night'), '2 nights');
  assert.strictEqual(H.count(1, 'child', 'children'), '1 child');
  assert.strictEqual(H.count(2, 'child', 'children'), '2 children');
});

test("December's calendar marks New Year's Day, and a day off added on it", () => {
  const { HOL, H } = load('airports.js', 'common.js', 'calendar.js', { localStorage: store() });
  const m = HOL.between(H.parse('2026-11-30'), H.parse('2027-01-03'), { '2027-01-02': [{ id: 'a', text: 'Bridge day', off: true }] });
  assert.ok(m['2027-01-01'].some(h => h.country === 'DE') && m['2027-01-01'].some(h => h.country === 'TR'));
  assert.ok(m['2026-12-25']);
  assert.strictEqual(m['2027-01-02'][0].name, 'Bridge day');
});

test('the live price asks Google Flights for the chosen cabin', async () => {
  const real = global.fetch, urls = [];
  process.env.SERPAPI_KEY = 'k';
  global.fetch = async u => { urls.push(String(u)); return { ok: true, json: async () => ({}) }; };
  try {
    const q = o => new URLSearchParams({ from: 'NUE', to: 'BCN', dep: '2027-01-20', adults: '1', currency: 'EUR', ...o });
    await flightLive(q({ cabin: 'business' })); await flightLive(q({})); await flightLive(q({ cabin: 'nonsense' }));
  } finally { global.fetch = real; delete process.env.SERPAPI_KEY; }
  assert.match(urls[0], /travel_class=3/);
  assert.doesNotMatch(urls[1], /travel_class/);
  assert.strictEqual(urls.length, 2);                  // an unknown cabin is economy: the saved answer
});
