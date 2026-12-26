/* Days off: public holidays of any country (and state), joined with weekends into long breaks for the fewest leave days. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const J = x => JSON.parse(JSON.stringify(x));
const store = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const lib = (fetch = () => Promise.reject(new Error('offline')), localStorage = store()) => load('airports.js', 'common.js', 'calendar.js', 'daysoff.js', { fetch, URL, localStorage });
const brief = p => p.options.map(o => `${o.s}..${o.e} ${o.days}d/${o.leave}`);

test('May 1st on a Tuesday: take Monday off, fly out Friday evening, four days away', () => {
  const { BRIDGE } = lib();
  const P = BRIDGE.plans({ hols: [{ date: '2029-05-01', name: 'Labour Day' }], from: '2029-04-01', to: '2029-05-31' });
  assert.equal(P.length, 1);
  const best = P[0].options[P[0].best];
  assert.deepStrictEqual(J([best.s, best.e, best.days, best.leave, best.leaveDays, best.eve]), ['2029-04-28', '2029-05-01', 4, 1, ['2029-04-30'], '2029-04-27']);
  // the longer breaks: each one only when it is longer than with fewer leave days
  assert.deepStrictEqual(J(brief(P[0])), ['2029-04-28..2029-05-01 4d/1', '2029-05-01..2029-05-06 6d/3', '2029-04-28..2029-05-06 9d/4']);
});

test('a day or two more at either end: the leave days added, and a weekend next to the new end comes along', () => {
  const { BRIDGE } = lib();
  const hols = [{ date: '2029-05-01', name: 'Labour Day' }], q = { hols, from: '2029-04-01', to: '2029-05-31', maxLeave: 1 };
  assert.deepStrictEqual(J(brief(BRIDGE.plans({ ...q, before: 1 })[0])), ['2029-04-27..2029-05-01 5d/2'], 'Friday too');
  assert.deepStrictEqual(J(brief(BRIDGE.plans({ ...q, after: 2 })[0])), ['2029-04-28..2029-05-03 6d/3'], 'Wednesday and Thursday too');
  // a Wednesday holiday, Monday and Tuesday off; two more days after reach Friday, and the weekend after comes free
  const W = BRIDGE.plans({ hols: [{ date: '2029-10-03', name: 'Unity Day' }], from: '2029-09-01', to: '2029-10-31', maxLeave: 2, after: 2 })[0];
  assert.ok(brief(W).includes('2029-09-29..2029-10-07 9d/4'), JSON.stringify(brief(W)));
});

test('a break may start before the period when days are added, never before today', () => {
  const { BRIDGE } = lib();
  const q = { hols: [{ date: '2027-01-01', name: "New Year's Day" }], from: '2027-01-01', to: '2027-12-31', maxLeave: 1, before: 1 };
  assert.deepStrictEqual(J(brief(BRIDGE.plans({ ...q, today: '2026-12-26' })[0])), ['2026-12-31..2027-01-03 4d/1']);
  assert.deepStrictEqual(J(BRIDGE.plans({ ...q, today: '2027-01-01' })), [], 'New Year\'s Eve has passed');
});

test('Christmas and New Year join into one entry when the leave days allow, else two', () => {
  const { BRIDGE } = lib();
  const hols = [{ date: '2025-12-25', name: 'Christmas Day' }, { date: '2025-12-26', name: "St. Stephen's Day" }, { date: '2026-01-01', name: "New Year's Day" }];
  const one = BRIDGE.plans({ hols, from: '2025-12-01', to: '2026-01-31', maxLeave: 4 });
  assert.equal(one.length, 1);
  assert.deepStrictEqual(J(one[0].hols.map(h => h.date)), ['2025-12-25', '2025-12-26', '2026-01-01']);
  assert.ok(brief(one[0]).includes('2025-12-25..2026-01-04 11d/4'), JSON.stringify(brief(one[0])));    // Mon 29, Tue 30, Wed 31 and Fri 2 off
  assert.equal(BRIDGE.plans({ hols, from: '2025-12-01', to: '2026-01-31', maxLeave: 2 }).length, 2);
});

test('a holiday on the weekend makes no break; a Friday–Saturday weekend counts its own days', () => {
  const { BRIDGE, HOLS } = lib();
  assert.deepStrictEqual(J(BRIDGE.plans({ hols: [{ date: '2027-05-01', name: 'Labour Day' }], from: '2027-04-01', to: '2027-05-31' })), []);   // a Saturday
  // Egypt: Thursday 2027-04-29 off, then Friday and Saturday: three days without leave
  assert.deepStrictEqual(J(HOLS.weekend('EG')), [5, 6]);
  const P = BRIDGE.plans({ hols: [{ date: '2027-04-29', name: 'Holiday' }], from: '2027-04-01', to: '2027-05-31', weekend: HOLS.weekend('EG'), maxLeave: 0 });
  assert.deepStrictEqual(J(brief(P[0])), ['2027-04-29..2027-05-01 3d/0']);
});

test('your own days off from the Calendar count as free days', () => {
  const { BRIDGE } = lib();
  const P = BRIDGE.plans({ hols: [{ date: '2029-05-01', name: 'Labour Day' }], from: '2029-04-01', to: '2029-05-31', own: ['2029-04-30'], maxLeave: 0 });
  assert.deepStrictEqual(J(brief(P[0])), ['2029-04-28..2029-05-01 4d/0']);
});

const nager = rows => rows.map(([date, name, types, counties, localName]) => ({ date, name, localName: localName || name, types, counties: counties || null, global: !counties, countryCode: 'XX' }));
const fakeFetch = (byUrl, log = []) => url => { log.push(String(url)); const b = byUrl(String(url));
  return b == null ? Promise.resolve({ ok: false, status: 500, text: async () => '' }) : Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify(b), json: async () => b }); };

test('Nager holidays: only the days off for everyone, each with its states; a day off in every state is national', async () => {
  const log = [];
  const f = fakeFetch(u => u.endsWith('/2027/DE') ? nager([['2027-01-01', "New Year's Day", ['Public']], ['2027-01-06', 'Epiphany', ['Public'], ['DE-BW', 'DE-BY', 'DE-ST']],
    ['2027-11-17', 'Repentance and Prayer Day', ['Public'], ['DE-SN']], ['2027-03-19', "Saint Joseph's Day", ['School'], ['DE-BY']]])
    : u.endsWith('/2027/GB') ? nager([['2027-01-01', "New Year's Day", ['Public'], ['GB-ENG', 'GB-NIR', 'GB-SCT', 'GB-WLS']], ['2027-01-02', '2 January', ['Public'], ['GB-SCT']]]) : null, log);
  const { HOLS } = lib(f);
  const de = await HOLS.year('DE', 2027);
  assert.deepStrictEqual(J(de.map(h => h.date + (h.regions ? ':' + h.regions.join(',') : ''))), ['2027-01-01', '2027-01-06:DE-BW,DE-BY,DE-ST', '2027-11-17:DE-SN']);
  assert.deepStrictEqual(J(HOLS.forRegion(de, 'DE', 'BY').map(h => h.name)), ["New Year's Day", 'Epiphany']);
  assert.deepStrictEqual(J(HOLS.forRegion(de, 'DE', '').map(h => h.name)), ["New Year's Day"], 'no state picked: the national days only');
  const R = HOLS.regions(de, 'DE');
  assert.equal(R.length, 16, 'every German state, also those without a day off of their own');
  assert.ok(R.some(r => r.code === 'BY' && r.name === 'Bavaria'));
  const gb = await HOLS.year('GB', 2027);
  assert.deepStrictEqual(J(gb.map(h => h.regions)), [null, ['GB-SCT']], 'New Year in all four nations is a national day');
  await HOLS.year('DE', 2027);
  assert.equal(log.filter(u => u.endsWith('/2027/DE')).length, 1, 'saved: asked once');
});

test('Türkiye: the Diyanet Bayram dates, no request', async () => {
  const log = [];
  const { HOLS } = lib(fakeFetch(() => null, log));
  const tr = await HOLS.year('TR', 2027);
  assert.ok(tr.some(h => h.date === '2027-03-09' && /Eid al-Fitr/.test(h.name)), 'Ramazan Bayramı from Diyanet (Nager says 10 March)');
  assert.equal(log.length, 0);
});

test('no connection: the saved holidays when there are any, else an error the page can show', async () => {
  const ls = store();
  const ok = lib(fakeFetch(() => nager([['2027-01-01', "New Year's Day", ['Public']]])), ls);
  await ok.HOLS.year('FR', 2027);
  ls.setItem('heybe.hol.FR.2027', JSON.stringify({ t: 1, list: JSON.parse(ls.getItem('heybe.hol.FR.2027')).list }));   // older than 30 days
  const off = lib(fakeFetch(() => null), ls);
  assert.equal((await off.HOLS.year('FR', 2027)).length, 1, 'old but better than nothing');
  await assert.rejects(off.HOLS.year('IT', 2027));
});

test('Bavaria: Assumption Day (Munich, not Nürnberg) and Augsburg\'s day are listed but not counted until ticked', () => {
  const { HOLS } = lib();
  const ex = HOLS.extras('DE', 'BY', 2027);
  assert.deepStrictEqual(J(ex.map(h => [h.date, h.optional])), [['2027-08-08', true], ['2027-08-15', true]]);
  assert.match(ex[1].note, /Munich.*not Nürnberg/);
  assert.deepStrictEqual(J(HOLS.extras('DE', 'BE', 2027)), []);
});

test('a break goes to the calendar as one all-day event, last day included', () => {
  const { CAL } = load('airports.js', 'common.js');
  const cal = { title: '🏖️ Labour Day', events: [{ kind: 'off', name: 'Labour Day', ci: '2029-04-28', co: '2029-05-01', note: '4 gün tatil, 1 gün izin' }] };
  const ics = CAL.ics(cal, '20290101T000000Z');
  assert.match(ics, /DTSTART;VALUE=DATE:20290428\r\nDTEND;VALUE=DATE:20290502\r\nSUMMARY:🏖️ Labour Day/);
  assert.match(ics, /DESCRIPTION:4 gün tatil\\, 1 gün izin\\nHeybe ile planlandı/);
  assert.match(CAL.google(cal), /dates=20290428%2F20290502/);
  assert.equal(CAL.fileName(cal), 'heybe-off-2029-04-28.ics');
});

test('a break names only the holidays inside it: Christmas that has passed is not in the New Year entry', () => {
  const { BRIDGE } = lib();
  const hols = [{ date: '2026-12-25', name: 'Christmas Day' }, { date: '2026-12-26', name: "St. Stephen's Day" }, { date: '2027-01-01', name: "New Year's Day" }];
  const P = BRIDGE.plans({ hols, from: '2026-12-26', to: '2027-03-31', maxLeave: 4 });
  assert.equal(P.length, 1);
  assert.deepStrictEqual(J(P[0].hols.map(h => h.name)), ["New Year's Day"]);
});
