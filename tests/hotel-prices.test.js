/* Dec 2026 audit: a hotel's price, its "cheapest on" site and its Book link must belong together. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const { hotelSearch, hotelFree } = require('../server.js');

const json = body => ({ ok: true, status: 200, json: async () => body });
const o = { city: 'Lisbon', ci: '2027-02-10', co: '2027-02-13', adults: 2, children: 0, rooms: 1 };

test('two sources of one place: the cheaper one\'s price, site and way to book stay together', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const google = { name: 'Star Inn', night: 70, total: 210, source: null, token: 'ChgItokenStarInn01', prices: [], gps: { latitude: 38.7, longitude: -9.1 } };
  const xotelo = { name: 'Star Inn', night: 85, total: 255, source: 'Booking.com', prices: [{ source: 'Booking.com', night: 85 }], link: 'https://www.tripadvisor.com/Hotel_Review-x.html' };
  const [a] = STAYS.merge([google], [xotelo]);
  assert.deepStrictEqual([a.night, a.source, a.token, a.prices.length], [70, null, 'ChgItokenStarInn01', 0]);   // not "€70, cheapest on Booking.com"
  assert.equal(a.link, xotelo.link);                                       // descriptive details still come from both
  const [b] = STAYS.merge([{ ...google, night: 175, total: 525 }], [{ ...xotelo, night: 163, total: 489, source: 'Booking.com' }]);
  assert.deepStrictEqual([b.night, b.source, b.token], [163, 'Booking.com', undefined]);                        // Book: Booking.com, not Google's €175
  assert.deepStrictEqual(Array.from(b.gps ? [b.gps.latitude] : []), [38.7]);
  // the whole stay decides when both have it: €100/night but €330 in all loses to €105/night, €315 in all
  const [c] = STAYS.merge([{ name: 'X', night: 100, total: 330, source: null }], [{ name: 'X', night: 105, total: 315, source: 'Agoda.com' }]);
  assert.equal(c.source, 'Agoda.com');
});

test('the budget per night is checked against the price per night shown', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const L = STAYS.live([{ name: 'Shown 110', night: 95, total: 330, rating: 4 }, { name: 'Shown 95', night: 120, total: 285, rating: 4 }], 3, '100');
  assert.deepStrictEqual(Array.from(L, p => p.name), ['Shown 95']);
});

test('Book: a Google place goes to its own offers; a site is searched by the place\'s name, not sorted by price', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const page = 'https://www.booking.com/hotel/pt/star.html';
  assert.equal(STAYS.book({ name: 'Star Inn', token: 'ChgItokenStarInn01', link: page }, o).label, 'Book');                  // cheapest offer, not Booking's price
  assert.equal(STAYS.book({ name: 'Star Inn', token: 'ChgItokenStarInn01', link: page, source: 'Booking.com' }, o).label, 'Book on Booking.com');
  assert.equal(STAYS.book({ name: 'Star Inn', token: 'ChgItokenStarInn01', source: 'Expedia' }, o).label, 'Book');           // an exact place beats a name search
  for (const source of ['Booking.com', 'Agoda.com', 'Expedia', 'Hotels.com']) {
    const u = STAYS.book({ name: 'Star Inn', source }, o).url;
    assert.ok(!/order=price|sort=/i.test(u), u);                           // sorted by price, cheaper other places came first
  }
});

test('Google list: "cheapest on" names the site of the lowest price, or none', async () => {
  process.env.SERPAPI_KEY = 'test';
  const prop = (night, prices) => ({ name: 'P' + night, rate_per_night: { extracted_lowest: night }, prices: prices.map(([source, n]) => ({ source, rate_per_night: { extracted_lowest: n } })) });
  global.fetch = async () => json({ properties: [prop(80, [['Expedia', 85], ['Booking.com', 80]]), prop(70, [['Expedia', 85]]), prop(60, [])] });
  const r = await hotelSearch(new URLSearchParams({ q: 'hotels in Lisbon source', ci: '2027-02-10', co: '2027-02-13' }));
  assert.deepStrictEqual(JSON.parse(r.body).properties.map(p => p.source), ['Booking.com', null, null]);
  delete process.env.SERPAPI_KEY;
});

/* Portugal, Feb 2027: Faro's "typical night" €42 came from 6 hostels, Lisbon's €95 from 5 hotels: Faro got 🏆 for hostel beds */
test('a country\'s cities are compared on hotels only, rated 3.5 or more, and say when they were asked', async () => {
  const { hotelCountry } = require('../server.js');
  const asked = [];
  const search = async p => { asked.push(p.get('kind'));
    return { status: 200, body: JSON.stringify({ ok: true, at: 1000 + asked.length, properties: [{ night: 40, rating: 3.2 }, { night: 90, rating: 4 }, { night: 100, rating: null }, { night: 110, rating: 4.5 }] }) }; };
  const r = JSON.parse((await hotelCountry(new URLSearchParams({ q: 'Portugal', ci: '2027-02-10', co: '2027-02-13' }), search)).body);
  assert.ok(asked.length && asked.every(k => k === 'hotel'), String(asked));
  assert.deepStrictEqual([r.cities[0].cheapest, r.cities[0].typical], [90, 100]);   // the 3.2-rated €40 is left out, as in the city list
  assert.equal(r.at, 1001);                                                          // the oldest city's time
  global.fetch = async url => { const u = new URL(String(url));
    if (u.pathname === '/api/list') return json({ error: null, result: { list: [{ name: 'Bunk', key: 'h1', accommodation_type: 'Hostel' }, { name: 'Inn', key: 'h2', accommodation_type: 'Hotel' }] } });
    return json({ error: null, result: { rates: [{ name: 'Booking.com', rate: 50 }] } }); };
  const f = JSON.parse((await hotelFree(new URLSearchParams({ q: 'Porto', ci: '2027-02-10', co: '2027-02-12', kind: 'hotel', currency: 'EUR' }))).body);
  assert.deepStrictEqual(f.properties.map(p => p.name), ['Inn']);
});

test('free source: the price is the cheapest on a site Book can open; the others stay in the list', async () => {
  global.fetch = async url => { const u = new URL(String(url));
    if (u.pathname === '/api/list') return json({ error: null, result: { list: [{ name: 'Casa', key: 'k1', accommodation_type: 'Hotel', url: 'https://www.tripadvisor.com/Hotel_Review-g1-d1-Reviews-Casa-Lisbon.html' },
      { name: 'Only Odd', key: 'k2', accommodation_type: 'Hotel', url: 'https://www.tripadvisor.com/Hotel_Review-g1-d2-Reviews-Odd-Lisbon.html' }] } });
    if (u.pathname === '/api/rates') return json({ error: null, result: { rates: { k1: [{ name: 'Prestigia', rate: 70 }, { name: 'Booking.com', rate: 90 }, { name: 'Agoda.com', rate: 95 }],
      k2: [{ name: 'StayForLong', rate: 60 }] }[u.searchParams.get('hotel_key')] } });
    return json({}); };
  const r = await hotelFree(new URLSearchParams({ q: 'Lisbon', ci: '2027-02-10', co: '2027-02-12', adults: '2', currency: 'EUR' }));
  const L = JSON.parse(r.body).properties, casa = L.find(x => x.name === 'Casa'), odd = L.find(x => x.name === 'Only Odd');
  assert.deepStrictEqual([casa.night, casa.total, casa.source], [90, 180, 'Booking.com']);
  assert.deepStrictEqual(casa.prices.map(x => x.source), ['Prestigia', 'Booking.com', 'Agoda.com']);
  assert.deepStrictEqual([odd.night, odd.source], [60, 'StayForLong']);   // no site Book can open: still its price, named
});
