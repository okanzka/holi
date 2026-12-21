/* Hotels page: live results for any city, cut to the nightly budget. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const P = [
  { name: 'Cheap Inn', type: 'Hotel', night: 60, rating: 4.1 },
  { name: 'Mid Hotel', type: 'Hotel', night: 120, rating: 4.4 },
  { name: 'Posh Palace', type: 'Hotel', night: 300, rating: 4.8 },
  { name: 'No Rate Hotel', type: 'Hotel', night: null, rating: 4.6 },
];

test('live list is cheapest first, unpriced places last', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const L = STAYS.live(P, 3, '');
  assert.deepStrictEqual(Array.from(L, p => p.name), ['Cheap Inn', 'Mid Hotel', 'Posh Palace', 'No Rate Hotel']);
  assert.equal(L[0].tot, 180);
});

test('a max per night drops places above it but keeps unpriced ones', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  assert.deepStrictEqual(Array.from(STAYS.live(P, 2, '150'), p => p.name), ['Cheap Inn', 'Mid Hotel', 'No Rate Hotel']);
});

test('nothing in, nothing out', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  assert.deepStrictEqual(Array.from(STAYS.live([], 2, '')), []);
  assert.deepStrictEqual(Array.from(STAYS.live(null, 2, '100')), []);
});

test('Book opens the site with the cheapest price, for this place and these dates', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const o = { city: 'Lisbon', ci: '2027-03-01', co: '2027-03-04', adults: 2, children: 0, rooms: 1 };
  const agoda = STAYS.book({ name: 'Cheap Inn', source: 'Agoda.com' }, o);
  assert.equal(agoda.site, 'Agoda');
  assert.match(agoda.url, /^https:\/\/www\.agoda\.com\/search\?textToSearch=Cheap%20Inn%2C%20Lisbon&checkIn=2027-03-01&los=3&rooms=1&adults=2/);
  const exp = STAYS.book({ name: 'Mid Hotel', source: 'Expedia' }, o);
  assert.equal(exp.site, 'Expedia');
  assert.match(exp.url, /destination=Mid%20Hotel%2C%20Lisbon&startDate=2027-03-01&endDate=2027-03-04/);
  assert.equal(agoda.label, 'Book on Agoda');
  // an unknown or missing source: not a guess on Booking.com (a name search there can find nothing, or another place),
  // but the place on Google Hotels, where its price came from, with every site's offer
  for (const source of ['Trip.com', null]) {
    const b = STAYS.book({ name: 'Posh Palace', source }, o);
    assert.equal(b.site, 'Google Hotels');
    assert.equal(b.label, 'Compare on Google Hotels');
    assert.equal(b.url, 'https://www.google.com/travel/search?q=Posh%20Palace%2C%20Lisbon%202027-03-01%20to%202027-03-04%202%20adults');
  }
});

/* Prague, Dec 2026: "Wellness Rooms Central" had a Google price but no source; Book opened a Booking.com name search,
   which found "No properties found" (and a place 10 km away) */
test('a Google place with no source is not sent to a Booking.com name search', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const o = { city: 'Prague', ci: '2026-12-26', co: '2026-12-28', adults: 1, children: 0, rooms: 1 };
  const b = STAYS.book({ name: 'Wellness Rooms Central', type: 'hotel', night: 38, source: null, link: null, prices: [] }, o);
  assert.ok(!b.url.includes('booking.com'), b.url);
  assert.equal(b.url, 'https://www.google.com/travel/search?q=Wellness%20Rooms%20Central%2C%20Prague%202026-12-26%20to%202026-12-28%201%20adults');
});

test('a Booking.com page from Google opens that very place, with the dates', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const o = { city: 'Prague', ci: '2026-12-26', co: '2026-12-28', adults: 1, children: 0, rooms: 1 };
  const b = STAYS.book({ name: 'Wellness Hostel Central', source: 'Booking.com',
    link: 'https://www.booking.com/hotel/cz/sauna-central.en-gb.html?aid=2068758&utm_source=seogooglelocal&label=x' }, o);
  assert.deepStrictEqual([b.site, b.label], ['Booking.com', 'Book on Booking.com']);
  assert.equal(b.url, 'https://www.booking.com/hotel/cz/sauna-central.en-gb.html?checkin=2026-12-26&checkout=2026-12-28&group_adults=1&group_children=0&no_rooms=1');
  // a Booking.com source without such a page: the Booking.com search, as before
  assert.match(STAYS.book({ name: 'Old Town Inn', source: 'Booking.com', link: 'https://oldtown.example' }, o).url, /^https:\/\/www\.booking\.com\/searchresults\.html\?ss=Old%20Town%20Inn%2C%20Prague/);
});
