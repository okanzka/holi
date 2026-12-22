/* Dec 2026 audit, the smaller ones: a fee counted once, the price's currency, and the bahn.de link on the phone build. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const { hotelGo } = require('../server.js');

const json = body => ({ ok: true, status: 200, json: async () => body });

/* FlixBus charges its platform fee once a booking: 2 adults at €20.38 each (€1.39 fee included) pay €39.37, not €40.76 */
test('Trip cost: a fee charged once a booking is not counted for each traveller', () => {
  const store = {}, localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  const { FLIX } = load('airports.js', 'common.js', { localStorage });
  const ride = FLIX.parse({ trips: [{ results: { a: { status: 'available', departure: { date: '2027-01-08T08:14:00+01:00' }, arrival: { date: '2027-01-08T12:18:00+01:00' },
    price: { total: 18.99, total_with_platform_fee: 20.38 }, legs: [{ means_of_transport: 'train' }] } } }] }, { date: '2027-01-08', adults: 1, currency: 'EUR' })[0];
  assert.equal(ride.fee, 1.39);
  const { COSTS } = load('airports.js', 'common.js', { localStorage });
  COSTS.add({ kind: 'train', title: 'FlixTrain', price: ride.price - ride.fee, fix: ride.fee, cur: 'EUR', pp: true });
  assert.equal(COSTS.sum('EUR', 2).total, 39.37);
  assert.equal(COSTS.sum('EUR', 1).total, 20.38);
});

test('Book for a Google place asks the offers in the trip\'s currency', async () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const b = STAYS.book({ name: 'Inn', token: 'ChgItokenInn00001' }, { city: 'London', ci: '2027-02-10', co: '2027-02-12', adults: 2, cur: 'GBP' });
  assert.equal(new URL(b.url).searchParams.get('currency'), 'GBP');
  process.env.SERPAPI_KEY = 'test';
  const asked = [];
  global.fetch = async url => { const u = new URL(String(url)); if (u.pathname === '/account.json') return json({ total_searches_left: 100 });
    asked.push(u.searchParams.get('currency')); return json({ prices: [] }); };
  const q = c => new URLSearchParams({ token: 'ChgItokenInn00001', q: 'Inn', ci: '2027-02-10', co: '2027-02-12', adults: '2', currency: c });
  await hotelGo(q('GBP')); await hotelGo(q('<x>'));
  assert.deepStrictEqual(asked, ['GBP', 'EUR']);
  delete process.env.SERPAPI_KEY;
});

/* the Streamlit build has no data/ folder: "Check price" opened the bahn.de home page instead of the trip */
test('bahn.de stations load from the public copy when the site has no data folder', async () => {
  const stations = [['8000284', 49.445615, 11.082989, 'Nürnberg Hbf']], urls = [];
  const fetch = async u => { urls.push(String(u)); return String(u).startsWith('data/') ? { ok: false, json: async () => null } : { ok: true, json: async () => stations }; };
  const { TRANSIT } = load('airports.js', 'common.js', { fetch });
  assert.deepStrictEqual({ ...(await TRANSIT.dbStation([49.445618, 11.082989])) }, { eva: '8000284', name: 'Nürnberg Hbf' });
  assert.equal(urls[0], 'data/db-stations.json');
  assert.match(urls[1], /^https:\/\/raw\.githubusercontent\.com\/okanzka\/holi\/main\/data\/db-stations\.json$/);
});
