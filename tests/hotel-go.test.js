/* Book for a Google Hotels place: straight to the booking site with the cheapest offer, not "Compare on Google Hotels".
   Prague, Dec 2026: Google's hotel list names no site for any place, so every Book button said "Compare on Google Hotels". */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const { hotelSearch, hotelGo } = require('../server.js');

const json = body => ({ ok: true, status: 200, json: async () => body });
const TOKEN = 'ChgI0N6w36Pz1tvgARoLL2cvMXRmZ24zN18QAQ';
// the place on Google Hotels for 15–17 Jan 2027, 2 adults (checked in a browser: Google opens it with these dates)
const PAGE = `https://www.google.com/travel/hotels/entity/${TOKEN}/prices?ts=CAESCgoCCAMKAggDEAAaGBIWEhIKBwjrDxABGA8SBwjrDxABGBEYAg`;

/* ---------- in the page ---------- */
test('a Google place: Book goes to the server, which finds its cheapest offer; the Google page is kept as the way back', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const o = { city: 'Prague', ci: '2027-01-15', co: '2027-01-17', adults: 2, children: 0, rooms: 1 };
  const b = STAYS.book({ name: 'Hotel Olga', source: null, token: TOKEN }, o);
  assert.equal(b.label, 'Book');
  assert.equal(b.keep, PAGE);                                       // saved in the shortlist: works without this server
  const u = new URL(b.url);
  assert.equal(u.pathname, '/hotels/go');
  assert.deepStrictEqual(Object.fromEntries(u.searchParams),
    { token: TOKEN, q: 'Hotel Olga, Prague', ci: '2027-01-15', co: '2027-01-17', adults: '2', currency: 'EUR', fb: PAGE });
  // more adults and other dates are in the page link too
  assert.match(STAYS.gHotel(TOKEN, { ci: '2027-02-03', co: '2027-02-07', adults: 3 }), /\?ts=CAESDgoCCAMKAggDCgIIAxAAGhgSFhISCgcI6w8QAhgDEgcI6w8QAhgHGAQ$/);
  // a Booking.com page wins when the price is Booking.com's; a place with no token is as before
  assert.equal(STAYS.book({ name: 'W', token: TOKEN, source: 'Booking.com', link: 'https://www.booking.com/hotel/cz/w.html' }, o).site, 'Booking.com');
  assert.equal(STAYS.book({ name: 'W', token: 'bad token!' }, o).label, 'Compare on Google Hotels');
});

/* ---------- the server ---------- */
test('the hotel list passes on each place\'s Google token', async () => {
  process.env.SERPAPI_KEY = 'test';
  global.fetch = async () => json({ properties: [{ name: 'Hotel Olga', property_token: TOKEN }, { name: 'Odd', property_token: '<script>' }] });
  const r = await hotelSearch(new URLSearchParams({ q: 'hotels in Prague token', ci: '2027-01-15', co: '2027-01-17' }));
  assert.deepStrictEqual(JSON.parse(r.body).properties.map(p => p.token), [TOKEN, null]);
  delete process.env.SERPAPI_KEY;
});

const offer = (source, night, link) => ({ source, link, rate_per_night: { extracted_lowest: night } });
const DETAILS = {
  featured_prices: [offer('Bluepillow', 40, 'https://www.google.com/aclk?ad=1')],     // ads: only when there is no other offer
  prices: [offer('Hotel Olga', 73, 'https://www.google.com/travel/lodging/clk?pc=olga'), offer('Slevomat.cz', 49, 'https://www.google.com/travel/lodging/clk?pc=slevomat'),
    offer('No link', 30, null), offer('No rate', 0, 'https://www.google.com/travel/lodging/clk?pc=zero')],
};
const ask = (extra = {}) => new URLSearchParams({ token: TOKEN, q: 'Hotel Olga, Prague', ci: '2027-01-15', co: '2027-01-17', adults: '2', fb: PAGE, ...extra });

test('Book on the server: a redirect to the cheapest offer with a link, asked once an hour', async () => {
  process.env.SERPAPI_KEY = 'test';
  const asked = [];
  global.fetch = async url => { const u = new URL(String(url));
    if (u.pathname === '/account.json') return json({ total_searches_left: 150 });
    asked.push(u.searchParams); return json(DETAILS); };
  const r = await hotelGo(ask());
  assert.deepStrictEqual([r.status, r.location], [302, 'https://www.google.com/travel/lodging/clk?pc=slevomat']);
  assert.equal(asked[0].get('property_token'), TOKEN);
  assert.deepStrictEqual([asked[0].get('check_in_date'), asked[0].get('check_out_date'), asked[0].get('adults')], ['2027-01-15', '2027-01-17', '2']);
  assert.equal((await hotelGo(ask())).location, r.location);
  assert.equal(asked.length, 1, 'the second Book on the same place is free');
  // no offers but ads: the cheapest ad; nothing at all: the place on Google Hotels
  global.fetch = async () => json({ featured_prices: DETAILS.featured_prices, prices: [] });
  assert.equal((await hotelGo(ask({ adults: '3' }))).location, 'https://www.google.com/aclk?ad=1');
  global.fetch = async () => json({ prices: [offer('No link', 30, null), offer('Broken', 20, 'https://x.example/a\r\nSet-Cookie: x=1')] });
  assert.equal((await hotelGo(ask({ adults: '4' }))).location, PAGE);
  delete process.env.SERPAPI_KEY;
});

test('Book on the server falls back to the place on Google Hotels, never to a site it was not given', async t => {
  process.env.SERPAPI_KEY = 'test';
  global.fetch = async () => { throw new Error('offline'); };
  assert.equal((await hotelGo(ask({ ci: '2027-04-01', co: '2027-04-03' }))).location, PAGE);
  let details = 0;
  global.fetch = async url => { const u = new URL(String(url));
    if (u.pathname === '/account.json') return json({ total_searches_left: 5 });
    details++; return json(DETAILS); };
  const later = Date.now() + 10 * 60e3; t.mock.method(Date, 'now', () => later);   // past the 5-minute memory of the quota
  const low = await hotelGo(ask({ ci: '2027-03-01', co: '2027-03-03' }));
  assert.deepStrictEqual([low.status, low.location, details], [302, PAGE, 0], 'few searches left: kept for the hotel lists');
  t.mock.restoreAll();
  // a bad token or dates, or a page that is not a Google Hotels place: no search, and no redirect to anywhere else
  assert.equal((await hotelGo(ask({ token: '../x' }))).location, PAGE);
  assert.equal((await hotelGo(ask({ co: '2027-01-15' }))).location, PAGE);
  assert.equal((await hotelGo(ask({ token: '../x', fb: 'https://evil.example/' }))).location, 'https://www.google.com/travel/hotels');
  delete process.env.SERPAPI_KEY;
  assert.equal((await hotelGo(ask({ ci: '2027-05-01', co: '2027-05-03' }))).location, PAGE, 'no key: the Google page');
});
