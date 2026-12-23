/* Hotels, stay planner and Things bugs found in the second 2026-12-23 review, each pinned by a test (fake fetch). */
const test = require('node:test');
const assert = require('node:assert');
const { page, okFetch, J } = require('./hotels-page');
const { load } = require('./load');
const fmt = d => d.toISOString().slice(0, 10);
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return fmt(d); };
const searches = p => p.calls.filter(c => c.startsWith('/hotels/search'));

test('a new Flights search forgets the dates of a deal picked before (Hotels showed Rome with Lisbon\'s dates)', async () => {
  const store = { 'heybe.trip': J({ from: 'NUE', to: 'ANY', city: 'Lisbon', start: '2027-03-01', end: '2027-03-05', chosen: { ci: '2027-03-01', co: '2027-03-05' }, adults: 2, children: 0, rooms: 1, currency: 'EUR', flex: 2 }) };
  const { make, tick } = require('./flights-page');
  const m = new Map(Object.entries(store));
  const f = make({ fetch: async () => ({ ok: true, status: 200, json: async () => ({ fares: [], outbound: { fares: [] } }) }), store: m });
  f.start(); await tick(50);
  Object.assign(f.form, {}); f.form.from.value = 'NUE'; f.form.to.value = 'FCO'; f.form.to.dataset = { code: 'FCO' };
  f.form.start.value = '2027-04-10'; f.form.end.value = '2027-04-15'; f.form.adults.value = '2'; f.form.currency.value = 'EUR';
  f.form.onsubmit({ preventDefault(){} }); await tick(50);
  assert.equal(JSON.parse(m.get('heybe.trip')).chosen, null);
});

test('🏨 on the same deal again keeps the stays chosen and the "Booked" marks', () => {
  const store = { 'heybe.trip': J({ from: 'NUE', to: 'LIS', city: 'Lisbon', start: '2027-03-01', end: '2027-03-05', adults: 2, currency: 'EUR' }) };
  const { STAYS } = page({ store, fetchImpl: okFetch(() => []) }).x;
  const deal = () => STAYS.start({ cities: [STAYS.city('LIS', '2027-03-01', '2027-03-05')], flightPP: 90, cur: 'EUR', label: 'NUE → Lisbon', flights: [] });
  deal();
  const P = STAYS.plan(); P.picks[0] = { name: 'Lisbon Inn', total: 320 }; P.booked = { f0: true, s0: true }; P.step = 1; STAYS.save(P);
  deal();
  assert.deepStrictEqual([STAYS.plan().picks[0] && STAYS.plan().picks[0].name, STAYS.plan().booked], ['Lisbon Inn', { f0: true, s0: true }]);
  STAYS.start({ cities: [STAYS.city('BCN', '2027-05-01', '2027-05-04')], flightPP: 90, cur: 'EUR', label: 'NUE → Barcelona', flights: [] });
  assert.deepStrictEqual(STAYS.plan().picks, [], 'another trip starts empty');
});

test('dates that have passed are not searched again (Hotels form, stay plan, server)', async () => {
  const trip = { from: 'NUE', to: 'LIS', city: 'Lisbon', start: day(60), end: day(64), chosen: null, adults: 2, children: 0, rooms: 1, currency: 'EUR', flex: 2 };
  const sig = [trip.city, trip.start, trip.end, null, null, 2, 0, 1].join('|');
  const store = { 'heybe.trip': J(trip), 'heybe.hotel': J({ sig, city: 'Lisbon', ci: day(-3), co: day(-1), flex: 0, adults: 2, children: 0, rooms: 1, budget: '', stars: [] }) };
  const p = page({ store, fetchImpl: okFetch(() => [{ name: 'Inn', night: 90, total: 180 }]) });
  await p.fire('DOMContentLoaded');
  assert.ok(searches(p).every(c => !c.includes('ci=' + day(-3))), searches(p).join(' '));
  assert.equal(JSON.parse(store['heybe.hotel']).ci, day(60));
  const store2 = { 'heybe.trip': J(trip), 'heybe.stayPlan': J({ cities: [{ code: 'BCN', city: 'Barcelona', cc: 'ES', ci: day(-30), co: day(-27), nights: 3 }], cur: 'EUR', label: 'NUE → BCN', flights: [], adults: 2, children: 0, picks: [], step: 0, kind: 'both' }) };
  const p2 = page({ store: store2, hash: '#stays', fetchImpl: okFetch(() => [{ name: 'Inn', night: 90, total: 270 }]) });
  await p2.fire('DOMContentLoaded');
  assert.ok(searches(p2).every(c => !c.includes('ci=' + day(-30))), searches(p2).join(' '));
  process.env.SERPAPI_KEY = 'k'; let sent = 0; global.fetch = async () => { sent++; return { ok: true, status: 200, json: async () => ({ properties: [] }) }; };
  delete require.cache[require.resolve('../server.js')];
  const r = await require('../server.js').hotelSearch(new URLSearchParams({ q: 'Rome', ci: day(-5), co: day(-2) }));
  assert.equal(r.status, 400); assert.equal(sent, 0);
});

test('one 🏨 Stays click on a multi-city route costs one search per city, not one more for an old city', async () => {
  const store = { 'heybe.trip': J({ from: 'NUE', to: 'LIS', city: 'Lisbon', tripType: 'mc', start: '2027-04-01', end: '2027-04-08', chosen: null, adults: 2, children: 0, rooms: 1, currency: 'EUR', flex: 2 }) };
  const p0 = page({ store, fetchImpl: okFetch(() => []) });
  p0.x.STAYS.start({ cities: [p0.x.STAYS.city('FCO', '2027-04-01', '2027-04-04')], flightPP: 120, cur: 'EUR', label: 'NUE → FCO → NUE', flights: [] });
  const p = page({ store, hash: '#stays', fetchImpl: okFetch(() => [{ name: 'Inn', night: 90, total: 270 }]) });
  await p.fire('DOMContentLoaded');
  assert.ok(!searches(p).some(c => /Lisbon/.test(decodeURIComponent(c))), searches(p).join(' '));
});

test('the stay planner prices a family\'s stay for everyone, not the adults only', async () => {
  const store = { 'heybe.trip': J({ from: 'NUE', to: 'LIS', city: '', start: '2027-03-01', end: '2027-03-05', adults: 2, children: 2, rooms: 1, currency: 'EUR' }),
    'heybe.stayPlan': J({ cities: [{ code: 'LIS', city: 'Lisbon', cc: 'PT', ci: '2027-03-01', co: '2027-03-05', nights: 4 }], flightPP: 100, cur: 'EUR', label: 'NUE → LIS', flights: [], adults: 2, children: 2, picks: [], step: 0, kind: 'both' }) };
  const p = page({ store, hash: '#stays', fetchImpl: okFetch(() => [{ name: 'Lisbon Hostel', night: 30, total: 120, type: 'hostel' }]) });
  await p.fire('DOMContentLoaded');
  assert.ok(searches(p).length && searches(p).every(c => c.includes('adults=4')), searches(p).join(' '));
});

test('Hotels "Max / night" typed in one currency is not used in another', async () => {
  const trip = { from: 'NUE', to: 'LIS', city: 'Lisbon', start: '2027-03-01', end: '2027-03-05', chosen: null, adults: 2, children: 0, rooms: 1, currency: 'EUR', flex: 2 };
  const store = { 'heybe.trip': J(trip) };
  const p0 = page({ store, fetchImpl: okFetch(() => []) }); await p0.fire('DOMContentLoaded');
  const S = JSON.parse(store['heybe.hotel']); S.budget = '80'; store['heybe.hotel'] = J(S);
  store['heybe.trip'] = J({ ...trip, currency: 'TRY' });
  const p = page({ store, fetchImpl: okFetch(u => u.searchParams.get('currency') === 'TRY' ? [{ name: 'Lisbon Inn', night: 2900, total: 11600 }] : []) });
  await p.fire('DOMContentLoaded');
  assert.match(p.els['#live'].innerHTML, /Lisbon Inn/);
});

test('Things: the trip city gets its country from the stay plan, and the retry uses Wikipedia\'s country names', async () => {
  const store = new Map([['heybe.trip', JSON.stringify({ to: 'ANY', city: 'Faro' })],
    ['heybe.stayPlan', JSON.stringify({ cities: [{ code: 'FAO', city: 'Faro', cc: 'PT', ci: '2027-03-01', co: '2027-03-04', nights: 3 }] })]]);
  const localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const titles = [];
  const fetch = async url => { const u = new URL(String(url)); const t = u.searchParams.get('titles');
    if (t) { titles.push(t); return { ok: true, status: 200, json: async () => ({ query: { pages: [{ title: t }] } }) }; }
    return { ok: true, status: 200, json: async () => ({ query: { pages: [] } }) }; };
  const { THINGS } = load('airports.js', 'common.js', 'stays.js', 'things.js', { localStorage, fetch });
  assert.equal(JSON.stringify(THINGS.cities().map(c => [c.city, c.cc])), '[["Faro","PT"]]');   // vm arrays: compare as text
  await THINGS.top('Van', null, 'TR');
  assert.deepStrictEqual(titles, ['Van', 'Van, Turkey']);
});

test('hotels whose names mix Latin and Greek letters are not merged into one', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js', { localStorage: { getItem: () => null, setItem(){} } });
  assert.equal(STAYS.merge([{ name: 'Hotel Αθήνα', night: 40 }, { name: 'Hotel Πλάκα', night: 60 }]).length, 2);
  assert.equal(STAYS.merge([{ name: 'Hotel Αθήνα', night: 40 }], [{ name: 'hotel αθηνα', night: 35 }]).length, 1);
});
