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
    { outFrom: '2026-12-13', outTo: '2027-01-09', inFrom: '2026-12-15', inTo: '2027-01-11' });
  assert.equal(IDEAS.flightsUrl(deal('RAK', 70)), 'index.html?from=NUE&to=RAK&start=2026-12-20&end=2026-12-24&trip=rt');
});

test('the home airport defaults to Nürnberg', () => {
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js');
  assert.equal(IDEAS.from(), 'NUE');
});
