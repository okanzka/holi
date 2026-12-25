/* Add to calendar: a trip as an .ics file (Apple, Outlook, Google) or a Google Calendar link.
   Flights are timed events at the airports' own times; stays are all-day events. The text is Turkish, like the share messages. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const C = () => load('airports.js', 'common.js').CAL;
const lines = ics => ics.split('\r\n');
const field = (ics, name) => lines(ics).filter(l => l.startsWith(name));

test('each airport gets its own time zone, islands included; unknown places get none', () => {
  const cal = C();
  assert.equal(cal.tz('NUE'), 'Europe/Berlin');
  assert.equal(cal.tz('LIS'), 'Europe/Lisbon');
  assert.equal(cal.tz('IST'), 'Europe/Istanbul');
  assert.equal(cal.tz('LPA'), 'Atlantic/Canary');          // Gran Canaria is an hour behind Madrid
  assert.equal(cal.tz('FNC'), 'Atlantic/Madeira');
  assert.equal(cal.tz('PDL'), 'Atlantic/Azores');
  assert.equal(cal.tz('MAD'), 'Europe/Madrid');
  assert.equal(cal.tz('JFK'), null);                        // a country with several zones: no guess
  assert.equal(cal.tz('XXX'), null);
});

test('a local airport time becomes UTC, summer and winter', () => {
  const cal = C();
  assert.equal(cal.utc('2027-01-02T10:00:00', 'Europe/Berlin'), '20270102T090000Z');
  assert.equal(cal.utc('2027-07-02T10:00', 'Europe/Berlin'), '20270702T080000Z');
  assert.equal(cal.utc('2027-01-02T10:00:00', 'Europe/Lisbon'), '20270102T100000Z');
  assert.equal(cal.utc('2027-01-02T10:00:00', 'Europe/Istanbul'), '20270102T070000Z');
  assert.equal(cal.utc('2027-01-02T23:30:00', 'Atlantic/Azores'), '20270103T003000Z');   // the next day in UTC
});

const trip = {
  title: 'Nuremberg → Lisbon → Nuremberg',
  events: [
    { kind: 'flight', from: 'NUE', to: 'LIS', dep: '2027-01-02T10:00:00', arr: '2027-01-02T12:40:00', airline: 'FR', flight: 'FR1234', url: 'https://www.ryanair.com/x?a=1&b=2' },
    { kind: 'stay', code: 'LIS', city: 'Lisbon', name: 'Casa, Alfama; rooftop', ci: '2027-01-02', co: '2027-01-06' },
    { kind: 'flight', from: 'LIS', to: 'NUE', dep: '2027-01-06T13:00:00', arr: '2027-01-06T16:50:00', airline: 'FR', flight: 'FR1235' },
  ],
};

test('the .ics file: a valid calendar with timed flights and all-day stays', () => {
  const ics = C().ics(trip, '20261225T120000Z');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'), ics.slice(0, 60));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal(field(ics, 'BEGIN:VEVENT').length, 3);
  assert.deepStrictEqual(field(ics, 'DTSTART'), ['DTSTART:20270102T090000Z', 'DTSTART;VALUE=DATE:20270102', 'DTSTART:20270106T130000Z']);
  assert.deepStrictEqual(field(ics, 'DTEND'), ['DTEND:20270102T124000Z', 'DTEND;VALUE=DATE:20270106', 'DTEND:20270106T155000Z']);   // a stay ends on check-out day (exclusive)
  assert.ok(field(ics, 'SUMMARY').some(l => l.includes('Nürnberg → Lizbon') && l.includes('FR1234')));
  assert.ok(ics.includes('yerel saat'), 'the description says the times are local');
  assert.ok(field(ics, 'SUMMARY').some(l => l.includes('Casa\\, Alfama\\; rooftop')), 'commas and semicolons are escaped');
  assert.equal(field(ics, 'DTSTAMP').length, 3);
  assert.equal(new Set(field(ics, 'UID')).size, 3, 'every event has its own UID');
  assert.ok(lines(ics).every(l => Buffer.byteLength(l, 'utf8') <= 75), 'long lines are folded at 75 bytes');
});

test('the same trip keeps the same UIDs, so adding it again updates it instead of doubling it', () => {
  const a = field(C().ics(trip, '20261225T120000Z'), 'UID'), b = field(C().ics(trip, '20261226T080000Z'), 'UID');
  assert.deepStrictEqual(a, b);
});

/* RFC 5545 3.8.2.2: DTEND is a local (floating) time only when DTSTART is one too. A UTC start with a floating end
   is read in the phone's own zone: a 9-hour flight became 1 hour in Istanbul, and ended before it started in Tokyo */
test('an airport without a known time zone: both ends on the local clock (floating), never one of each; the end never before the start', () => {
  const times = e => { const ics = C().ics({ title: 'x', events: [{ kind: 'flight', ...e }] }, '20261225T120000Z'); return [...field(ics, 'DTSTART'), ...field(ics, 'DTEND')]; };
  assert.deepStrictEqual(times({ from: 'NUE', to: 'JFK', dep: '2027-01-02T10:00:00', arr: '2027-01-02T13:00:00' }), ['DTSTART:20270102T100000', 'DTEND:20270102T130000']);
  assert.deepStrictEqual(times({ from: 'JFK', to: 'LHR', dep: '2027-01-02T18:00:00', arr: '2027-01-03T06:30:00' }), ['DTSTART:20270102T180000', 'DTEND:20270103T063000']);
  // Tokyo 17:00 → New York 16:00 the same day (local clocks): the end would come first, so 2 hours instead
  assert.deepStrictEqual(times({ from: 'NRT', to: 'JFK', dep: '2027-01-02T17:00:00', arr: '2027-01-02T16:00:00' }), ['DTSTART:20270102T170000', 'DTEND:20270102T190000']);
  // both zones known: both in UTC, as before
  assert.deepStrictEqual(times({ from: 'NUE', to: 'IST', dep: '2027-01-02T10:00:00', arr: '2027-01-02T14:00:00' }), ['DTSTART:20270102T090000Z', 'DTEND:20270102T110000Z']);
  // no arrival time: 2 hours, in the departure's zone
  assert.deepStrictEqual(times({ from: 'NUE', to: 'JFK', dep: '2027-01-02T10:00:00' }), ['DTSTART:20270102T090000Z', 'DTEND:20270102T110000Z']);
});

test('two trips from one airport on the same days keep their own trip event (the route is in its UID)', () => {
  const cal = C();
  const uid = to => field(cal.ics(cal.make([{ from: 'NUE', to, dep: '2027-01-02T10:00:00' }, { from: to, to: 'NUE', dep: '2027-01-09T10:00:00' }]), '20261225T120000Z'), 'UID');
  const a = uid('BCN'), b = uid('LIS');
  assert.equal(a.length, 3); assert.equal(b.length, 3);
  assert.equal(a.filter(x => b.includes(x)).length, 0, a.join() + ' / ' + b.join());
  assert.deepStrictEqual(uid('BCN'), a, 'the same trip again: the same UIDs');
});

test('a flight with only a date is an all-day event; one without arrival lasts 2 hours', () => {
  const one = e => C().ics({ title: 'x', events: [e] }, '20261225T120000Z');
  const a = one({ kind: 'flight', from: 'NUE', to: 'LIS', dep: '2027-01-02' });
  assert.deepStrictEqual([field(a, 'DTSTART'), field(a, 'DTEND')], [['DTSTART;VALUE=DATE:20270102'], ['DTEND;VALUE=DATE:20270103']]);
  const b = one({ kind: 'flight', from: 'LIS', to: 'NUE', dep: '2027-01-06T13:00:00' });
  assert.deepStrictEqual([field(b, 'DTSTART'), field(b, 'DTEND')], [['DTSTART:20270106T130000Z'], ['DTEND:20270106T150000Z']]);
});

test('every time zone in the table is one the browser knows', () => {
  const cal = C();
  for (const z of new Set(Object.values(cal.TZ))) assert.doesNotThrow(() => new Intl.DateTimeFormat('en-US', { timeZone: z }), z);
});

test('a trip of flights only gets one all-day event for the whole trip too', () => {
  const ics = C().ics({ title: 'Nuremberg → Lisbon → Nuremberg', events: [trip.events[0], trip.events[2]] }, '20261225T120000Z');
  assert.equal(field(ics, 'BEGIN:VEVENT').length, 3);
  assert.ok(field(ics, 'DTSTART;VALUE=DATE:20270102').length === 1 && field(ics, 'DTEND;VALUE=DATE:20270107').length === 1);
});

test('Google Calendar: one event for the whole trip, every flight in its details', () => {
  const u = new URL(C().google(trip));
  assert.equal(u.origin + u.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(u.searchParams.get('action'), 'TEMPLATE');
  assert.equal(u.searchParams.get('text'), trip.title);
  assert.equal(u.searchParams.get('dates'), '20270102/20270107');
  const d = u.searchParams.get('details');
  assert.match(d, /2 Ocak.*10:00.*Nürnberg → Lizbon/);
  assert.match(d, /Casa, Alfama; rooftop/);
});

test('a stay without a hotel yet is still on the calendar, under its Turkish city name', () => {
  const ics = C().ics({ title: 'x', events: [{ kind: 'stay', code: 'LIS', city: 'Lisbon', ci: '2027-01-02', co: '2027-01-06' }] }, '20261225T120000Z');
  assert.ok(field(ics, 'SUMMARY').some(l => l.includes('Lizbon')), ics);
});

test('the file name says where and when', () => {
  assert.equal(C().fileName(trip), 'heybe-NUE-LIS-2027-01-02.ics');
});

test('the share menu offers the calendar only when the button carries a trip', () => {
  const { SHARE } = load('airports.js', 'common.js');
  const plain = SHARE.btn('hello'), withCal = SHARE.btn('hello', 'Share', trip);
  assert.doesNotMatch(plain, /data-cal/);
  const m = withCal.match(/data-cal="([^"]*)"/);
  assert.ok(m, withCal);
  const back = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
  assert.equal(back.events.length, 3);
});

test('make: flights in time order, a stay after the flight that lands that day, empty fields left out; the title is the route', () => {
  const cal = C().make([
    { from: 'LIS', to: 'NUE', dep: '2027-01-06T18:00:00', arr: '2027-01-06T22:00:00', airline: 'TP', flight: null, url: '' },
    { from: 'NUE', to: 'LIS', dep: '2027-01-02T10:00:00', arr: null, airline: 'FR', flight: 'FR1', url: 'https://x/1' }, null],
    [{ code: 'LIS', ci: '2027-01-02', co: '2027-01-06', name: null }, { code: 'OPO', ci: '2027-01-06', co: '2027-01-06' }]);
  assert.equal(cal.title, 'Nürnberg → Lizbon → Nürnberg');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(cal.events)), [
    { kind: 'flight', from: 'NUE', to: 'LIS', dep: '2027-01-02T10:00:00', airline: 'FR', flight: 'FR1', url: 'https://x/1' },
    { kind: 'stay', code: 'LIS', ci: '2027-01-02', co: '2027-01-06' },
    { kind: 'flight', from: 'LIS', to: 'NUE', dep: '2027-01-06T18:00:00', arr: '2027-01-06T22:00:00', airline: 'TP' }]);
  assert.equal(C().make([], []), null, 'nothing to add: no calendar in the menu');
  assert.equal(C().make([{ from: 'NUE', to: 'LIS', dep: '' }]), null);
});

test('make and the share message: a gap between two flights (Rome, then Milan) is a train or a bus, not a flight', () => {
  const { CAL, SHARE } = load('airports.js', 'common.js');
  const legs = [{ from: 'NUE', to: 'FCO', dep: '2027-01-02' }, { from: 'MXP', to: 'NUE', dep: '2027-01-06' }];
  assert.equal(CAL.make(legs).title, 'Nürnberg → Roma 🚆 Milano → Nürnberg');
  const head = SHARE.trip({ legs, nights: 4, pp: 80, cur: 'EUR' }).split('\n')[0];
  assert.match(head, /^✈️ Nürnberg → Roma.* 🚆 Milano.* → Nürnberg$/);
  assert.equal(SHARE.trip({ legs: [{ from: 'NUE', to: 'FCO', dep: '2027-01-02' }, { from: 'FCO', to: 'NUE', dep: '2027-01-06' }] }).split('\n')[0].includes('🚆'), false);
});

test('a stay plan in the calendar: flights at their saved times (the way back too), each stay with its hotel; "No booking needed" is just the city', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js', { localStorage: { getItem: () => null, setItem(){}, removeItem(){} } });
  const P = { cities: [{ code: 'LIS', city: 'Lisbon', ci: '2027-01-02', co: '2027-01-04' }, { code: 'OPO', city: 'Porto', ci: '2027-01-04', co: '2027-01-06' }],
    picks: [{ name: 'Casa Alfama', total: 200, link: 'https://www.booking.com/h' }, { name: 'No booking needed', total: 0 }],
    flights: [{ from: 'NUE', to: 'LIS', dep: '2027-01-02', ret: '2027-01-06', url: 'https://r/1', time: '2027-01-02T10:00:00', arr: '2027-01-02T12:30:00', rtime: '2027-01-06T13:00:00' },
      { from: 'LIS', to: 'OPO', dep: '2027-01-04', url: 'https://r/2', time: '2027-01-05T09:00:00' }] };
  const cal = JSON.parse(JSON.stringify(STAYS.cal(P)));
  const fl = cal.events.filter(e => e.kind === 'flight'), st = cal.events.filter(e => e.kind === 'stay');
  assert.deepStrictEqual(fl.map(e => [e.from, e.to, e.dep, e.arr || null]), [
    ['NUE', 'LIS', '2027-01-02T10:00:00', '2027-01-02T12:30:00'],
    ['LIS', 'OPO', '2027-01-04', null],                         // a saved time of another day is not this flight's
    ['LIS', 'NUE', '2027-01-06T13:00:00', null]]);
  assert.deepStrictEqual(st.map(e => [e.code, e.name || null, e.url || null]), [['LIS', 'Casa Alfama', 'https://www.booking.com/h'], ['OPO', null, null]]);
  assert.match(C().ics(cal), /SUMMARY:🏨 Konaklama · Porto/);
});
