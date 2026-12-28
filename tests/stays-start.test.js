/* 🏨 on every Flights option opens the stay planner: STAYS.start keeps only cities with nights, takes a party of its own (Meet up),
   and with one city fills the Hotels search with the same place and nights. */
const test = require('node:test');
const assert = require('node:assert');
const { page, okFetch, J } = require('./hotels-page');
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

const trip = { from: 'NUE', to: 'BCN', city: 'Rome', start: day(60), end: day(64), chosen: null, adults: 3, children: 1, currency: 'EUR' };
const stays = () => { const p = page({ store: { 'heybe.trip': J(trip) }, fetchImpl: okFetch(() => []) }); p.toasts = []; p.x.H.toast = m => p.toasts.push(m); p.location = p.win.location; return p; };

test('one city: the Hotels search gets its place and nights, the plan the trip\'s travellers', () => {
  const p = stays(), { STAYS, H } = p.x;
  STAYS.start({ cities: [STAYS.city('BCN', day(61), day(65))], flightPP: 80, cur: 'EUR', label: 'NUE → Barcelona', flights: [] });
  const t = H.trip(), P = STAYS.plan();
  assert.deepStrictEqual([t.city, t.chosen], ['Barcelona', { ci: day(61), co: day(65) }]);
  assert.deepStrictEqual([P.adults, P.children], [3, 1]);
  assert.equal(p.location.href, 'hotels.html#stays');
});

test('Meet up: the plan sleeps the party it is given, not the trip\'s travellers', () => {
  const { STAYS } = stays().x;
  STAYS.start({ cities: [STAYS.city('BCN', day(61), day(65))], flightPP: 100, cur: 'EUR', party: { adults: 2, children: 0 }, flights: [] });
  assert.deepStrictEqual([STAYS.plan().adults, STAYS.plan().children], [2, 0]);
});

test('a city with no night (a flight on the day you land) is left out; none left: a message, no page change', () => {
  const p = stays(), { STAYS, H } = p.x;
  STAYS.start({ cities: [STAYS.city('BCN', day(61), day(61)), STAYS.city('LIS', day(61), day(64))], flights: [] });
  assert.deepStrictEqual(STAYS.plan().cities.map(c => c.code), ['LIS']);
  assert.equal(H.trip().city, 'Lisbon');
  p.location.href = '';
  STAYS.start({ cities: [STAYS.city('OPO', day(92), day(92))], flights: [] });
  assert.equal(p.location.href, '');
  assert.ok(p.toasts.some(m => /No nights/.test(m)), p.toasts.join(' | '));
});

test('an airport missing from the list keeps the city name the fare gave', () => {
  const { STAYS } = stays().x;
  assert.equal(STAYS.city('ZZZ', day(61), day(63), 'Somewhere').city, 'Somewhere');
  assert.equal(STAYS.city('BCN', day(61), day(63), 'Somewhere').city, 'Barcelona');
});
