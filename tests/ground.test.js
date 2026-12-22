/* Buses (FlixBus) and trains (Transitous): turning their answers into rides. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const flixAnswer = {
  stations: { s1: { name: 'Berlin ZOB' }, s2: { name: 'Munich ZOB' } },
  trips: [{ results: {
    a: { status: 'available', departure: { date: '2026-12-12T07:40:00+01:00', station_id: 's1' }, arrival: { date: '2026-12-12T14:10:00+01:00', station_id: 's2' },
      duration: { hours: 6, minutes: 30 }, price: { total: 37.99, total_with_platform_fee: 38.98 }, available: { seats: 12 }, legs: [{ means_of_transport: 'bus' }] },
    b: { status: 'available', departure: { date: '2026-12-12T00:15:00+01:00', station_id: 's1' }, arrival: { date: '2026-12-12T09:55:00+01:00', station_id: 's2' },
      duration: { hours: 9, minutes: 40 }, price: { total: 29.5 }, available: { seats: 3 }, legs: [{ means_of_transport: 'bus' }, { means_of_transport: 'train' }] },
    c: { status: 'full', departure: { date: '2026-12-12T09:00:00+01:00' }, arrival: { date: '2026-12-12T15:00:00+01:00' }, price: { total: 5 } },
  } }],
};

test('FlixBus rides: available ones only, cheapest first, with transfers and stations', () => {
  const { FLIX } = load('airports.js', 'common.js');
  const r = FLIX.parse(flixAnswer, { from: 'A', to: 'B', date: '2026-12-12', adults: 2, currency: 'EUR' });
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].price, 29.5);
  assert.strictEqual(r[0].transfers, 1);
  assert.strictEqual(r[0].modes.join(), 'bus,train');
  assert.strictEqual(r[1].mins, 390);
  assert.strictEqual(r[1].price, 38.98);                // what you pay, platform fee included
  assert.strictEqual(r[1].fromSt, 'Berlin ZOB');
  assert.match(r[0].url, /departureCity=A&arrivalCity=B&rideDate=12.12.2026&adult=2/);
});

/* Dec 2026 audit: shop.flixbus.com only sells in US dollars (Munich→Prague €25.88 opened as $29.98);
   and with include_after_midnight_rides the next night's 01:15 bus was "the cheapest on 9 Jan" */
test('FlixBus Book opens the shop of the price\'s currency, with the way back when there is one', () => {
  const { FLIX } = load('airports.js', 'common.js');
  const host = cur => new URL(FLIX.bookUrl({ from: 'A', to: 'B', date: '2027-01-08', adults: 1, currency: cur })).host;
  assert.deepStrictEqual(['EUR', 'GBP', 'PLN', 'HUF', 'CZK', 'SEK', 'DKK', 'NOK', 'TRY', 'USD', undefined].map(host),
    ['shop.global.flixbus.com', 'shop.flixbus.co.uk', 'shop.flixbus.pl', 'shop.flixbus.hu', 'shop.flixbus.cz', 'shop.flixbus.se',
      'shop.flixbus.dk', 'shop.flixbus.no', 'shop.flixbus.com.tr', 'shop.flixbus.com', 'shop.global.flixbus.com']);
  const u = new URL(FLIX.bookUrl({ from: 'A', to: 'B', date: '2027-01-08', back: '2027-01-12', adults: 2, currency: 'EUR' }));
  assert.deepStrictEqual([u.searchParams.get('rideDate'), u.searchParams.get('backRideDate'), u.searchParams.get('adult')], ['08.01.2027', '12.01.2027', '2']);
  const r = FLIX.parse(flixAnswer, { from: 'A', to: 'B', date: '2026-12-12', adults: 1, currency: 'GBP' });
  assert.match(r[0].url, /^https:\/\/shop\.flixbus\.co\.uk\/search\?/);
});

test('FlixBus rides of one day only: a bus after midnight belongs to the next day', async () => {
  const asked = [];
  const fetch = async u => { asked.push(String(u)); return { ok: true, status: 200, json: async () => ({ stations: {}, trips: [{ results: {
    late: { status: 'available', departure: { date: '2027-01-10T01:15:00+01:00' }, arrival: { date: '2027-01-10T09:00:00+01:00' }, price: { total: 22, total_with_platform_fee: 23.38 } },
    day: { status: 'available', departure: { date: '2027-01-09T08:00:00+01:00' }, arrival: { date: '2027-01-09T15:00:00+01:00' }, price: { total: 24.49, total_with_platform_fee: 25.88 } },
  } }] }) }; };
  const { FLIX } = load('airports.js', 'common.js', { fetch });
  const r = await FLIX.search({ from: 'A', to: 'B', date: '2027-01-09', adults: 1, currency: 'EUR' });
  assert.deepStrictEqual(Array.from(r, x => x.price), [25.88]);
  assert.ok(!asked[0].includes('include_after_midnight_rides'), asked[0]);
});

test('FlixBus: an empty or broken answer gives no rides', () => {
  const { FLIX } = load('airports.js', 'common.js');
  assert.strictEqual(FLIX.parse(null, {}).length, 0);
  assert.strictEqual(FLIX.parse({ trips: [{}] }, {}).length, 0);
});

const leg = (o) => ({ mode: 'HIGHSPEED_RAIL', displayName: 'ICE 1162', from: { name: 'Nürnberg Hbf' }, to: { name: 'Berlin Hbf' },
  startTime: '2026-12-12T08:01:00Z', endTime: '2026-12-12T10:48:00Z', agencyName: 'DB Fernverkehr AG', agencyUrl: 'https://www.bahn.de', ...o });

test('Transitous trips: walking left out, also from the times (the train\'s own times, as on the ticket)', () => {
  const { TRANSIT } = load('airports.js', 'common.js');
  const r = TRANSIT.parse({ itineraries: [
    { startTime: '2026-12-12T07:55:00Z', endTime: '2026-12-12T10:52:00Z', duration: 10620, transfers: 0, legs: [{ mode: 'WALK' }, leg(), { mode: 'WALK' }] },
    { startTime: 'x', endTime: 'y', duration: 60, legs: [{ mode: 'WALK' }] } ] });
  assert.strictEqual(r.length, 1);
  assert.deepStrictEqual([r[0].dep, r[0].arr, r[0].mins], ['2026-12-12T08:01:00Z', '2026-12-12T10:48:00Z', 167]);   // not 07:55 → 10:52
  assert.strictEqual(r[0].legs.length, 1);
  assert.strictEqual(r[0].legs[0].name, 'ICE 1162');
});

test('train booking: DB trips go to bahn.de, others to the operator', () => {
  const { TRANSIT } = load('airports.js', 'common.js');
  const db = TRANSIT.parse({ itineraries: [{ startTime: '2026-12-12T08:01:00Z', endTime: 'e', duration: 1, legs: [leg()] }] })[0];
  assert.strictEqual(TRANSIT.bookUrl(db), 'https://www.bahn.de');   // the filled-in search comes from dbLink()
  const obb = TRANSIT.parse({ itineraries: [{ startTime: 's', endTime: 'e', duration: 1, legs: [leg({ agencyName: 'ÖBB', agencyUrl: 'https://www.oebb.at' })] }] })[0];
  assert.strictEqual(TRANSIT.bookUrl(obb), 'https://www.oebb.at');
});

/* bahn.de ignores station names alone (empty search for today): it needs the DB station numbers, and the time in German time */
test('train booking: the bahn.de link carries the DB station numbers and the German departure time', async () => {
  const stations = [['8000284', 49.445615, 11.082989, 'Nürnberg Hbf'], ['8011160', 52.525589, 13.369548, 'Berlin Hbf'], ['8098160', 52.5262, 13.3700, 'Berlin Hbf (tief)']];
  const fetch = async (u) => { assert.match(String(u), /data\/db-stations\.json$/); return { ok: true, json: async () => stations }; };
  const { TRANSIT } = load('airports.js', 'common.js', { fetch });
  const it = TRANSIT.parse({ itineraries: [{ startTime: '2026-12-06T10:03:00Z', endTime: 'e', duration: 1, legs: [
    leg({ startTime: '2026-12-06T10:03:00Z', from: { name: 'Nürnberg Hbf', lat: 49.445618, lon: 11.082989 }, to: { name: 'S+U Berlin Hauptbahnhof', lat: 52.525143, lon: 13.369612 } })] }] })[0];
  const u = await TRANSIT.dbLink(it);
  const q = new URLSearchParams(u.split('#')[1]);
  assert.ok(u.startsWith('https://www.bahn.de/buchung/fahrplan/suche#'));
  assert.strictEqual(q.get('soei'), '8000284');
  assert.strictEqual(q.get('zoei'), '8011160');                     // the nearest station, not the one 120 m away
  assert.strictEqual(q.get('soid'), 'A=1@O=Nürnberg Hbf@L=8000284@');
  assert.strictEqual(q.get('zo'), 'Berlin Hbf');
  assert.strictEqual(q.get('hd'), '2026-12-06T11:03:00');            // 10:03 UTC is 11:03 in Germany
  // a stop with no DB station nearby: the operator's site, not an empty bahn.de search
  const far = TRANSIT.parse({ itineraries: [{ startTime: 's', endTime: 'e', duration: 1, legs: [leg({ from: { name: 'Nowhere', lat: 10, lon: 10 } })] }] })[0];
  assert.strictEqual(await TRANSIT.dbLink(far), 'https://www.bahn.de');
});

test('FlixBus reachable places: the price range in the asked currency, and whether a train goes there', () => {
  const { FLIX } = load('airports.js', 'common.js');
  const r = FLIX.parseReachable({ result: [
    { uuid: 'p', name: 'Prague', country: 'CZ', min_duration: 270.4, transportation_category: ['bus', 'train'], price: { EUR: { min: 14.48, avg: 20 } } },
    { uuid: 'x', name: 'Nowhere', country: 'DE', price: {} },
  ] }, 'EUR');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].min, 14.48);
  assert.strictEqual(r[0].mins, 270);
  assert.ok(r[0].train && r[0].bus);
});

/* A town picked on the Trains page ("Munich") plans from its main station, not from a point in the city centre
   (which made the first leg a U-Bahn or a walk). The local name ("München") is asked too. */
test('trains from a town leave from its main station', async () => {
  const asked = [], planned = [];
  const stop = (name, lat, lon, country = 'DE') => ({ type: 'STOP', name, lat, lon, country });
  const fetch = async url => {
    const u = new URL(url);
    if (u.pathname.endsWith('/geocode')) {
      const q = u.searchParams.get('text'); asked.push(q + '|' + u.searchParams.get('type'));
      const data = q === 'Munich' && !u.searchParams.get('type')
        ? [{ type: 'PLACE', name: 'Munich', lat: 48.137, lon: 11.575, country: 'DE', areas: [{ name: 'München', adminLevel: 6, default: true }] }]
        : q === 'Munich' ? [stop('Munich - Bus Station', 48.142, 11.55), stop('Quinconces Munich', 44.8, -0.57, 'FR')]
        : q === 'München' ? [stop('München Ost', 48.127, 11.605), stop('München Hbf', 48.140, 11.558), stop('Hauptbahnhof', 52.52, 13.37)]
        : q === 'Nowhere' ? [stop('Nowhere Bus Stop', 50, 10)]
        : [];
      return { ok: true, status: 200, json: async () => data };
    }
    planned.push(u.searchParams.get('fromPlace'));
    return { ok: true, status: 200, json: async () => ({ itineraries: [] }) };
  };
  const { TRANSIT } = load('airports.js', 'common.js', { fetch, URL });
  const town = (await TRANSIT.places('Munich'))[0];
  assert.strictEqual(town.kind, 'Town');
  assert.strictEqual(town.local, 'München');
  const st = await TRANSIT.mainStation(town);
  assert.strictEqual(st.name, 'München Hbf');                 // Hbf beats Ost and the bus station; the far "Hauptbahnhof" is ignored
  const r = await TRANSIT.plan({ from: town, to: { name: 'Augsburg Hbf', lat: 48.365, lon: 10.886, kind: 'Station' }, time: '2026-12-12T08:00:00Z' });
  assert.strictEqual(planned[0], '48.14,11.558');
  assert.strictEqual(r.from.name, 'München Hbf');
  assert.strictEqual(r.to.name, 'Augsburg Hbf');               // a station stays as picked
  // no main station found: the town itself, as before
  const lone = { name: 'Nowhere', lat: 50, lon: 10, country: 'DE', kind: 'Town' };
  assert.strictEqual(await TRANSIT.mainStation(lone), null);
  const n = asked.length; await TRANSIT.mainStation(town); assert.strictEqual(asked.length, n, 'asked once per town');
});
