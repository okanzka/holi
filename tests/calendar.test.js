/* Calendar: public holidays in Bavaria (Nürnberg, Munich) and Türkiye, only full days off, and your own plans. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const store = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const dates = (list, c) => list.filter(h => h.country === c).map(h => h.date);

test('Easter falls on the right Sunday', () => {
  const { HOL, H } = load('airports.js', 'common.js', 'calendar.js');
  assert.deepStrictEqual([...['2024', '2025', '2026', '2027', '2038'].map(y => H.fmt(HOL.easter(+y)))],
    ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25']);
});

test('Bavaria 2026: the 13 days off, Assumption marked Munich only', () => {
  const { HOL } = load('airports.js', 'common.js', 'calendar.js');
  const de = HOL.bavaria(2026);
  assert.deepStrictEqual([...de.map(h => h.date)], ['2026-01-01', '2026-01-06', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14',
    '2026-05-25', '2026-06-04', '2026-08-15', '2026-10-03', '2026-11-01', '2026-12-25', '2026-12-26']);
  assert.match(de.find(h => h.date === '2026-08-15').note, /Munich only, not Nürnberg/);
  assert.ok(!de.some(h => /Buß|Easter Sunday|Whit Sunday/.test(h.name + h.local)));   // not days off in Bavaria
});

test('Türkiye 2026: national days and both Bayrams, no half-day arife or 28 October', () => {
  const { HOL } = load('airports.js', 'common.js', 'calendar.js');
  const tr = dates(HOL.year(2026), 'TR');
  assert.deepStrictEqual([...tr], ['2026-01-01', '2026-03-20', '2026-03-21', '2026-03-22', '2026-04-23', '2026-05-01', '2026-05-19',
    '2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30', '2026-07-15', '2026-08-30', '2026-10-29']);
  assert.ok(!tr.includes('2026-03-19') && !tr.includes('2026-05-26') && !tr.includes('2026-10-28'));
});

test('Bayram dates follow Diyanet; a year without published dates has none', () => {
  const { HOL } = load('airports.js', 'common.js', 'calendar.js');
  const tr27 = dates(HOL.year(2027), 'TR');
  for (const d of ['2027-03-09', '2027-03-11', '2027-05-16', '2027-05-19']) assert.ok(tr27.includes(d), d);
  assert.ok(!tr27.includes('2027-03-08') && !tr27.includes('2027-05-15'));   // arife
  assert.strictEqual(HOL.hasEid(2040), false);
  assert.strictEqual(dates(HOL.year(2040), 'TR').length, 7);
});

test('both countries on the same day are listed together', () => {
  const { HOL } = load('airports.js', 'common.js', 'calendar.js');
  assert.deepStrictEqual([...HOL.byDate(2026)['2026-05-01'].map(h => h.country)], ['DE', 'TR']);
});

test('plans are added, kept per day and deleted', () => {
  const { PLANS } = load('airports.js', 'common.js', 'calendar.js', { localStorage: store() });
  assert.strictEqual(PLANS.add('2026-12-24', '   '), null);
  const a = PLANS.add('2026-12-24', ' Fly to Istanbul ');
  PLANS.add('2026-12-24', 'Dinner');
  assert.deepStrictEqual([...PLANS.on('2026-12-24').map(p => p.text)], ['Fly to Istanbul', 'Dinner']);
  PLANS.remove('2026-12-24', a.id);
  assert.deepStrictEqual([...PLANS.on('2026-12-24').map(p => p.text)], ['Dinner']);
  PLANS.remove('2026-12-24', PLANS.on('2026-12-24')[0].id);
  assert.strictEqual(JSON.stringify(PLANS.all()), '{}');
});

test('Bayram dates are known through 2030 (Diyanet lists)', () => {
  const { HOL } = load('airports.js', 'common.js', 'calendar.js');
  const tr = y => dates(HOL.year(y), 'TR');
  for (const d of ['2028-02-26', '2028-05-08', '2029-02-14', '2029-04-27', '2030-02-06', '2030-04-13']) assert.ok(tr(+d.slice(0, 4)).includes(d), d);
  assert.ok(!tr(2029).includes('2029-02-13') && !tr(2030).includes('2030-04-12'));   // arife
});

test('a plan marked as a day off shows as your own holiday; plain plans do not', () => {
  const { HOL, PLANS } = load('airports.js', 'common.js', 'calendar.js', { localStorage: store() });
  const off = PLANS.add('2031-03-24', 'Ramazan Bayramı', true);
  PLANS.add('2031-03-24', 'Visit family');
  PLANS.add('2030-12-31', 'Bridge day', true);
  const mine = HOL.byDate(2031, PLANS.all())['2031-03-24'].filter(h => h.country === 'MY');
  assert.deepStrictEqual([...mine.map(h => h.name)], ['Ramazan Bayramı']);
  assert.strictEqual(mine[0].id, off.id);
  assert.deepStrictEqual([...dates(HOL.year(2031, PLANS.all()), 'MY')], ['2031-03-24']);   // only that year
  assert.strictEqual(dates(HOL.year(2031), 'MY').length, 0);                               // no plans given, none
  PLANS.remove('2031-03-24', off.id);
  assert.strictEqual(dates(HOL.year(2031, PLANS.all()), 'MY').length, 0);
});
