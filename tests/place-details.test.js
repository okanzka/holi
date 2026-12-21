/* Hotels and hostels: one photo on the card; a tap opens a window with all photos and details of that place. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const { hotelSearch, hotelFree } = require('../server.js');

const json = body => ({ ok: true, status: 200, json: async () => body });

/* ---------- the server passes on the photos and details ---------- */
const SERP = { properties: [{
  name: 'Hotel Roma', type: 'hotel', link: 'https://hotelroma.example', description: 'Near Termini station',
  rate_per_night: { extracted_lowest: 80 }, total_rate: { extracted_lowest: 160 }, overall_rating: 4.3, reviews: 1200, extracted_hotel_class: 3,
  images: Array.from({ length: 10 }, (_, i) => ({ thumbnail: `https://t.example/${i}.jpg`, original_image: i === 1 ? undefined : `https://o.example/${i}.jpg` })),
  gps_coordinates: { latitude: 41.9, longitude: 12.5 },
  amenities: Array.from({ length: 15 }, (_, i) => 'Amenity ' + i),
  check_in_time: '3:00 PM', check_out_time: '11:00 AM', location_rating: 4.6,
  prices: [{ source: 'Expedia', rate_per_night: { extracted_lowest: 85 } }, { source: 'Booking.com', rate_per_night: { extracted_lowest: 80 } },
    { source: 'No rate', rate_per_night: {} }, { source: 'Agoda', rate_per_night: { extracted_lowest: 90 } },
    { source: 'Trip.com', rate_per_night: { extracted_lowest: 95 } }, { source: 'Hotels.com', rate_per_night: { extracted_lowest: 99 } }],
  nearby_places: [{ name: 'Roma Termini', transportations: [{ type: 'Walking', duration: '5 min' }] },
    { name: 'Fiumicino Airport', transportations: [{ type: 'Taxi', duration: '35 min' }, { type: 'Public transport', duration: '50 min' }] },
    { name: 'Colosseum' }, { name: 'Fourth place' }],
}] };

test('Google Hotels: the card photo, up to 8 big photos and the details of each place', async () => {
  process.env.SERPAPI_KEY = 'test';
  global.fetch = async () => json(SERP);
  const r = await hotelSearch(new URLSearchParams({ q: 'hotels in Rome photos', ci: '2027-03-10', co: '2027-03-12', adults: '2', currency: 'EUR' }));
  const h = JSON.parse(r.body).properties[0];
  assert.equal(h.image, 'https://t.example/0.jpg');                                   // small, for the card
  assert.deepStrictEqual(h.photos, ['https://o.example/0.jpg', 'https://t.example/1.jpg', 'https://o.example/2.jpg', 'https://o.example/3.jpg',
    'https://o.example/4.jpg', 'https://o.example/5.jpg', 'https://o.example/6.jpg', 'https://o.example/7.jpg']);   // big ones, a small one when there is no big one
  assert.deepStrictEqual([h.checkIn, h.checkOut, h.locationRating], ['3:00 PM', '11:00 AM', 4.6]);
  assert.deepStrictEqual(h.prices, [{ source: 'Booking.com', night: 80 }, { source: 'Expedia', night: 85 }, { source: 'Agoda', night: 90 }, { source: 'Trip.com', night: 95 }]);
  assert.deepStrictEqual(h.nearby, [{ name: 'Roma Termini', how: 'Walking 5 min' }, { name: 'Fiumicino Airport', how: 'Taxi 35 min' }, { name: 'Colosseum', how: '' }]);
  assert.equal(h.amenities.length, 12);
  assert.equal(h.source, 'Booking.com');                                               // the site of the price shown, not the first one Google names
  delete process.env.SERPAPI_KEY;
});

test('free source: its one photo and the booking sites cheapest first', async () => {
  global.fetch = async url => { const u = new URL(String(url));
    if (u.pathname === '/api/list') return json({ error: null, result: { list: [
      { name: 'Grand Hotel', key: 'k1', accommodation_type: 'Hotel', url: 'https://www.tripadvisor.com/Hotel_Review-g1-d1-Reviews-Grand-Lisbon.html', review_summary: { rating: 4.5, count: 900 }, image: 'https://img.example/1.jpg', geo: { latitude: 38.7, longitude: -9.1 } },
      { name: 'Sunny Hostel', key: 'k2', accommodation_type: 'Hostel', url: 'https://www.tripadvisor.com/Hotel_Review-g1-d2-Reviews-Sunny-Lisbon.html', review_summary: {} }] } });
    if (u.pathname === '/api/rates') return json({ error: null, result: { rates: { k1: [{ name: 'Booking.com', rate: 120, tax: 10 }, { name: 'Agoda.com', rate: 110, tax: null }, { name: 'Zero', rate: 0 }], k2: [] }[u.searchParams.get('hotel_key')] } });
    return json({}); };
  const r = await hotelFree(new URLSearchParams({ q: 'Lisbon', ci: '2027-04-10', co: '2027-04-12', adults: '2', currency: 'EUR' }));
  const list = JSON.parse(r.body).properties, g = list.find(x => x.name === 'Grand Hotel'), s = list.find(x => x.name === 'Sunny Hostel');
  assert.deepStrictEqual(g.photos, ['https://img.example/1.jpg']);
  assert.deepStrictEqual(g.prices, [{ source: 'Agoda.com', night: 110 }, { source: 'Booking.com', night: 130 }]);
  assert.deepStrictEqual([g.night, g.source], [110, 'Agoda.com']);                     // unchanged
  assert.deepStrictEqual([s.photos, s.prices], [[], []]);
});

/* ---------- in the page ---------- */
test('TripAdvisor photos are asked in the size they are shown (not the 1 MB original); others stay as they are', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const ta = 'https://dynamic-media-cdn.tripadvisor.com/media/photo-o/0b/32/e0/79/exterior-night.jpg';
  assert.equal(STAYS.photo(ta), ta + '?w=400&h=300&s=1');
  assert.equal(STAYS.photo(ta + '?w=50', 1200, -1), ta + '?w=1200&h=-1&s=1');
  assert.equal(STAYS.photo('https://lh5.googleusercontent.com/p/abc=w287'), 'https://lh5.googleusercontent.com/p/abc=w287');   // Google sizes the card photos
  // Google's big photos come as =s10000 (2.6 MB): the window asks for its own width
  assert.equal(STAYS.photo('https://lh3.googleusercontent.com/grass-cs/AL4_8W=s10000', 1200, -1), 'https://lh3.googleusercontent.com/grass-cs/AL4_8W=s1200');
  assert.equal(STAYS.photo('https://lh5.googleusercontent.com/p/abc', 1200, -1), 'https://lh5.googleusercontent.com/p/abc=s1200');
  assert.equal(STAYS.photo('https://hotel.example/big.jpg', 1200, -1), 'https://hotel.example/big.jpg');
  assert.equal(STAYS.photo(null), '');
});

test('the details window: big photos, facts, other sites, map and the place page', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const g = { name: 'Hotel Roma', type: 'hotel', link: 'https://hotelroma.example', description: 'Near Termini station', rating: 4.3, reviews: 1200, stars: 3,
    image: 'https://t.example/0.jpg', photos: ['https://o.example/0.jpg', 'https://o.example/1.jpg', 'https://o.example/0.jpg'], gps: { latitude: 41.9, longitude: 12.5 },
    amenities: ['Free Wi-Fi', 'Pool'], checkIn: '3:00 PM', checkOut: '11:00 AM', locationRating: 4.6,
    prices: [{ source: 'Expedia', night: 85 }, { source: 'Booking.com', night: 80 }], nearby: [{ name: 'Roma Termini', how: 'Walking 5 min' }] };
  const d = STAYS.details(g);
  assert.deepStrictEqual(Array.from(d.photos), ['https://o.example/0.jpg', 'https://o.example/1.jpg']);   // each photo once
  assert.deepStrictEqual(Array.from(d.facts), ['Hotel', '★★★', '⭐ 4.3 (1,200 reviews)', 'Location 4.6 / 5']);
  assert.deepStrictEqual(Array.from(d.prices, p => p.source), ['Booking.com', 'Expedia']);
  assert.equal(d.map, 'https://www.google.com/maps/search/?api=1&query=41.9%2C12.5');
  assert.deepStrictEqual({ ...d.page }, { label: 'Hotel website', url: 'https://hotelroma.example' });

  const ta = 'https://dynamic-media-cdn.tripadvisor.com/media/photo-o/1.jpg';
  const x = STAYS.details({ name: 'Sunny Hostel', type: 'Hostel', link: 'https://www.tripadvisor.com/Hotel_Review-x.html', image: ta, rating: null, reviews: 0 });
  assert.deepStrictEqual(Array.from(x.photos), [ta + '?w=1200&h=-1&s=1']);              // old saved results have no photos list: the card photo, big
  assert.deepStrictEqual(Array.from(x.facts), ['Hostel', 'no rating yet']);
  assert.equal(x.map, null);
  assert.deepStrictEqual({ ...x.page }, { label: 'Reviews on Tripadvisor', url: 'https://www.tripadvisor.com/Hotel_Review-x.html' });

  // a Booking.com page is where Book goes: not also shown as "Hotel website"
  assert.equal(STAYS.details({ name: 'W', link: 'https://www.booking.com/hotel/cz/sauna-central.en-gb.html?aid=1' }).page, null);

  const none = STAYS.details({ name: 'Bare', link: 'javascript:alert(1)', photos: ['javascript:alert(1)', 'http://plain.example/a.jpg'] });
  assert.deepStrictEqual(Array.from(none.photos), []);                                  // only https photos
  assert.equal(none.page, null);                                                        // and only http(s) links
});
