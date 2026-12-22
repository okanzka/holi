/* Dec 2026 audit of the Train page: the right town's FlixTrain, the right day, the right link. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const leg = (o) => ({ mode: 'HIGHSPEED_RAIL', displayName: 'ICE 1162', from: { name: 'Nürnberg Hbf' }, to: { name: 'Berlin Hbf' },
  startTime: '2026-12-12T08:01:00Z', endTime: '2026-12-12T10:48:00Z', agencyName: 'DB Fernverkehr AG', agencyUrl: '', ...o });
const trip = (...legs) => ({ startTime: 's', endTime: 'e', duration: 1, legs });

test('"after 00:30" is 00:30 at the station, whatever the phone\'s time zone', () => {
  const { TRANSIT } = load('airports.js', 'common.js');
  assert.equal(TRANSIT.at('2027-01-08', '00:30', 'Europe/Berlin'), '2027-01-07T23:30:00.000Z');   // a phone on Istanbul time asked for 7 Jan 22:30 Berlin
  assert.equal(TRANSIT.at('2027-07-08', '08:00', 'Europe/Berlin'), '2027-07-08T06:00:00.000Z');   // summer time
  assert.equal(TRANSIT.at('2027-03-28', '03:30', 'Europe/Berlin'), '2027-03-28T01:30:00.000Z');   // the hour the clocks go forward
  assert.equal(TRANSIT.at('2027-01-08', '08:00', 'Europe/London'), '2027-01-08T08:00:00.000Z');
  assert.equal(TRANSIT.day('2027-01-07T23:30:00Z', 'Europe/Berlin'), '2027-01-08');                // the station's day, for "+1" and Trip cost
});

test('a FlixTrain is not sent to bahn.de: DB does not sell it', () => {
  const { TRANSIT } = load('airports.js', 'common.js');
  const flx = TRANSIT.parse({ itineraries: [trip(leg({ displayName: 'FLX 20', agencyName: 'FlixTrain-de' }))] })[0];
  assert.deepStrictEqual([TRANSIT.isFlix(flx), TRANSIT.isDB(flx)], [true, false]);
  const mixed = TRANSIT.parse({ itineraries: [trip(leg(), leg({ displayName: 'FLX 30', agencyName: 'FlixTrain-de' }))] })[0];
  assert.deepStrictEqual([TRANSIT.isFlix(mixed), TRANSIT.isDB(mixed)], [false, false]);           // bahn.de cannot price the FLX part
  const db = TRANSIT.parse({ itineraries: [trip(leg(), leg({ agencyName: 'DB Regio AG Bayern' }))] })[0];
  assert.equal(TRANSIT.isDB(db), true);
});

test('the bahn.de link asks for the trip\'s adults', async () => {
  const stations = [['8000284', 49.445615, 11.082989, 'Nürnberg Hbf'], ['8011160', 52.525589, 13.369548, 'Berlin Hbf']];
  const { TRANSIT } = load('airports.js', 'common.js', { fetch: async () => ({ ok: true, json: async () => stations }) });
  const it = TRANSIT.parse({ itineraries: [trip(leg({ from: { name: 'Nürnberg Hbf', lat: 49.445618, lon: 11.082989 }, to: { name: 'Berlin Hbf', lat: 52.525143, lon: 13.369612 } }))] })[0];
  assert.equal(new URLSearchParams((await TRANSIT.dbLink(it, 2)).split('#')[1]).get('r'), '13:16:KLASSENLOS:2');
  assert.equal(new URLSearchParams((await TRANSIT.dbLink(it)).split('#')[1]).get('r'), '13:16:KLASSENLOS:1');
});

/* "Frankfurt (Oder)" became FlixBus's first "Frankfurt" (am Main), 500 km away */
test('FlixTrain: the FlixBus town nearest the station, or none', () => {
  const { FLIX } = load('airports.js', 'common.js');
  const towns = [{ id: 'fm', name: 'Frankfurt', lat: 50.0806, lon: 8.6391 }, { id: 'sl', name: 'Słubice', lat: 52.3511, lon: 14.5605 }, { id: 'fo', name: 'Frankfurt (Oder)', lat: 52.3472, lon: 14.5506 }];
  assert.equal(FLIX.nearest(towns, { lat: 52.3366, lon: 14.5463 }).id, 'fo');
  assert.equal(FLIX.nearest(towns, { lat: 48.1, lon: 11.5 }), null);                // nothing near Munich in this list
  assert.equal(FLIX.nearest(towns, {}).id, 'fm');                                    // no place to compare: the first, as before
});
