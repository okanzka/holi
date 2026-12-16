/* Weather badges on the destination cards: which days count, forecast vs typical, the summary, and the Open-Meteo calls (faked here). */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const js = v => JSON.parse(JSON.stringify(v));
const TODAY = '2026-11-20';

test('stay days: dep..ret (ret excluded), at least 3 and at most 7', () => {
  const { WX } = load('airports.js', 'common.js', 'weather.js');
  assert.deepStrictEqual(js(WX.stayDays('2027-07-01', '2027-07-03')), ['2027-07-01', '2027-07-02', '2027-07-03']);
  assert.deepStrictEqual(js(WX.stayDays('2027-07-01', '2027-07-06')), ['2027-07-01', '2027-07-02', '2027-07-03', '2027-07-04', '2027-07-05']);
  assert.equal(WX.stayDays('2027-07-01', '2027-07-30').length, 7);
  assert.equal(WX.stayDays('2027-07-01', null).length, 3);          // one way: the first 3 days
});

test('mode: forecast inside 16 days (days past the horizon dropped), climate after', () => {
  const { WX } = load('airports.js', 'common.js', 'weather.js');
  assert.deepStrictEqual(js(WX.plan('2026-11-25', '2026-11-28', TODAY)), { mode: 'f', days: ['2026-11-25', '2026-11-26', '2026-11-27'] });
  assert.deepStrictEqual(js(WX.plan('2026-12-05', '2026-12-10', TODAY)).days, ['2026-12-05']);   // horizon ends 12-05
  assert.equal(WX.plan('2026-12-06', '2026-12-10', TODAY).mode, 'c');
  assert.equal(WX.plan('2026-11-10', '2026-11-12', TODAY), null);  // in the past
});

test('icons: WMO codes for the forecast, rain and cloud for typical days', () => {
  const { WX } = load('airports.js', 'common.js', 'weather.js');
  assert.equal(WX.icon({ c: 0 }), '☀️');
  assert.equal(WX.icon({ c: 2 }), '⛅');
  assert.equal(WX.icon({ c: 61 }), '🌧️');
  assert.equal(WX.icon({ c: 95 }), '⛈️');
  assert.equal(WX.icon({ c: 73 }), '🌨️');
  assert.equal(WX.icon({ p: 0, cl: 5 }), '☀️');
  assert.equal(WX.icon({ p: 0, cl: 50 }), '⛅');
  assert.equal(WX.icon({ p: 0, cl: 90 }), '☁️');
  assert.equal(WX.icon({ p: 6, cl: 90 }), '🌧️');
});

test('summary: average high and the most common icon; nothing when days are missing', () => {
  const { WX } = load('airports.js', 'common.js', 'weather.js');
  const k = d => 'f|BJV|' + d;
  WX.cache.set(k('2026-11-25'), { t: 18.4, c: 1 });
  WX.cache.set(k('2026-11-26'), { t: 20.1, c: 1 });
  WX.cache.set(k('2026-11-27'), { t: 17, c: 61 });
  assert.deepStrictEqual(js(WX.summary('BJV', '2026-11-25', '2026-11-28', TODAY)), { t: 19, i: '☀️', typ: false });
  assert.equal(WX.summary('BJV', '2026-11-25', '2026-11-30', TODAY), null);   // 11-28 and 11-29 not loaded
});

test('badge: filled from the cache, an empty placeholder otherwise, nothing without coordinates', () => {
  const { WX } = load('airports.js', 'common.js', 'weather.js');
  ['2027-07-01', '2027-07-02', '2027-07-03'].forEach(d => WX.cache.set('c|BJV|' + d, { t: 29.2, p: 0, cl: 0 }));
  const d = { dest: 'BJV', dep: '2027-07-01', ret: '2027-07-04' };
  const b = WX.badge(d, TODAY);
  assert.match(b, /☀️ ~29°C/);
  assert.match(b, /typical/);
  assert.match(WX.badge({ dest: 'BJV', dep: '2027-08-01', ret: '2027-08-04' }, TODAY), /data-wx="BJV\|2027-08-01\|2027-08-04"[^>]*><\/span>/);
  assert.equal(WX.badge({ dest: 'ZZZ', dep: '2027-08-01' }, TODAY), '');
});

test('load: one forecast call and 3 archive calls (one per past year) for many deals, typical days averaged, results cached, failures quiet', async () => {
  const calls = [];
  const fetch = async url => {
    calls.push(url);
    const u = new URL(url), n = u.searchParams.get('latitude').split(',').length;
    const s = u.searchParams.get('start_date'), e = u.searchParams.get('end_date');
    const time = []; for (let d = new Date(s); d <= new Date(e); d.setDate(d.getDate() + 1)) time.push(d.toISOString().slice(0, 10));
    const yr = +s.slice(0, 4), hot = { 2025: 33, 2024: 30, 2023: 27 }[yr];   // 3 past years -> average 30
    const daily = url.includes('archive')
      ? { time, temperature_2m_max: time.map(() => hot), precipitation_sum: time.map(() => 0), cloud_cover_mean: time.map(() => 0) }
      : { time, temperature_2m_max: time.map(() => 20), weather_code: time.map(() => 3) };
    const one = { daily };
    return { ok: true, status: 200, json: async () => n > 1 ? Array(n).fill(one) : one };
  };
  const { WX } = load('airports.js', 'common.js', 'weather.js', { fetch, URL });
  const deals = [
    { dest: 'BJV', dep: '2026-11-25', ret: '2026-11-28' },
    { dest: 'BCN', dep: '2026-11-26', ret: '2026-11-29' },
    { dest: 'BJV', dep: '2027-07-01', ret: '2027-07-04' },
    { dest: 'BCN', dep: '2027-08-01', ret: '2027-08-03' },
    { dest: 'ZZZ', dep: '2027-08-01', ret: '2027-08-03' },
  ];
  await WX.load(deals, TODAY);
  assert.equal(calls.length, 4);
  assert.ok(calls.some(u => u.includes('api.open-meteo.com/v1/forecast')));
  for (const y of [2025, 2024, 2023]) assert.ok(calls.some(u => u.includes('archive-api.open-meteo.com') && u.includes(`start_date=${y}-07-01`) && u.includes(`end_date=${y}-08-03`)), y);
  assert.deepStrictEqual(js(WX.summary('BCN', '2026-11-26', '2026-11-29', TODAY)), { t: 20, i: '☁️', typ: false });
  assert.deepStrictEqual(js(WX.summary('BCN', '2027-08-01', '2027-08-03', TODAY)), { t: 30, i: '☀️', typ: true });
  await WX.load(deals, TODAY);
  assert.equal(calls.length, 4);                                     // all cached: no new calls

  const { WX: W2 } = load('airports.js', 'common.js', 'weather.js', { fetch: async () => { throw new Error('offline'); }, URL });
  await W2.load(deals, TODAY);                                       // does not throw
  assert.equal(W2.summary('BJV', '2027-07-01', '2027-07-04', TODAY), null);
});

/* Open-Meteo answers 429 when asked too often: the badges must come back later, and a reload must not ask again. */
const store = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const meteo = calls => async url => {
  calls.push(url);
  const u = new URL(url), s = u.searchParams.get('start_date'), e = u.searchParams.get('end_date');
  const time = []; for (let d = new Date(s); d <= new Date(e); d.setDate(d.getDate() + 1)) time.push(d.toISOString().slice(0, 10));
  const daily = url.includes('archive')
    ? { time, temperature_2m_max: time.map(() => 30), precipitation_sum: time.map(() => 0), cloud_cover_mean: time.map(() => 0) }
    : { time, temperature_2m_max: time.map(() => 20), weather_code: time.map(() => 3) };
  return { ok: true, status: 200, json: async () => ({ daily }) };
};
const DEALS = [{ dest: 'BCN', dep: '2026-11-26', ret: '2026-11-29' }, { dest: 'BCN', dep: '2027-08-01', ret: '2027-08-03' }];

test('a refused call (429) is asked again after a pause, not never', async () => {
  let refuse = true; const calls = [];
  const ok = meteo(calls);
  const fetch = async url => refuse ? (calls.push(url), { ok: false, status: 429, json: async () => ({ error: true }) }) : ok(url);
  const { WX } = load('airports.js', 'common.js', 'weather.js', { fetch, URL, localStorage: store() });
  await WX.load(DEALS, TODAY);
  assert.equal(WX.summary('BCN', '2027-08-01', '2027-08-03', TODAY), null);
  const n = calls.length;
  refuse = false;
  await WX.load(DEALS, TODAY);
  assert.equal(calls.length, n, 'right after a 429: wait');
  WX.pauseUntil = 0;                                                  // the pause is over
  await WX.load(DEALS, TODAY);
  assert.deepStrictEqual(js(WX.summary('BCN', '2027-08-01', '2027-08-03', TODAY)), { t: 30, i: '☀️', typ: true });
  assert.deepStrictEqual(js(WX.summary('BCN', '2026-11-26', '2026-11-29', TODAY)), { t: 20, i: '☁️', typ: false });
});

test('weather is kept on this device: typical for 30 days, a forecast for 3 hours', async () => {
  const ls = store(), calls = [];
  const { WX } = load('airports.js', 'common.js', 'weather.js', { fetch: meteo(calls), URL, localStorage: ls });
  await WX.load(DEALS, TODAY);
  assert.ok(calls.length > 0);
  // next visit, offline: both still shown, nothing asked
  const none = async () => { throw new Error('offline'); };
  const { WX: W2 } = load('airports.js', 'common.js', 'weather.js', { fetch: none, URL, localStorage: ls });
  assert.deepStrictEqual(js(W2.summary('BCN', '2027-08-01', '2027-08-03', TODAY)), { t: 30, i: '☀️', typ: true });
  assert.deepStrictEqual(js(W2.summary('BCN', '2026-11-26', '2026-11-29', TODAY)), { t: 20, i: '☁️', typ: false });
  // 4 hours later: the forecast is stale and gone, the typical weather stays
  const realNow = Date.now;
  const { WX: W3 } = load('airports.js', 'common.js', 'weather.js', { fetch: none, URL, localStorage: ls, Date: class extends Date { static now() { return realNow() + 4 * 3600e3; } } });
  assert.equal(W3.summary('BCN', '2026-11-26', '2026-11-29', TODAY), null);
  assert.ok(W3.summary('BCN', '2027-08-01', '2027-08-03', TODAY));
});

/* ---------- sea temperature (Open-Meteo Marine), beach places only ---------- */
const marine = (calls, temp) => async url => {
  calls.push(url);
  const u = new URL(url), n = u.searchParams.get('latitude').split(',').length;
  const s = u.searchParams.get('start_date'), e = u.searchParams.get('end_date');
  const time = []; for (let d = new Date(s); d <= new Date(e); d.setDate(d.getDate() + 1)) time.push(d.toISOString().slice(0, 10));
  const one = { daily: { time, sea_surface_temperature_max: time.map((d, j) => temp(+s.slice(0, 4), j)) } };
  return { ok: true, status: 200, json: async () => n > 1 ? Array(n).fill(one) : one };
};

test('sea: every beach place is a known airport with coordinates; cities only near the sea are left out', () => {
  const { WX, AP } = load('airports.js', 'common.js', 'weather.js');
  const bad = [...WX.SEA].filter(c => !AP.byCode(c) || AP.byCode(c).lat == null);
  assert.deepStrictEqual(js(bad), []);
  for (const c of ['AYT', 'BJV', 'PMI', 'MLA', 'HRG']) assert.ok(WX.SEA.has(c), c);
  for (const c of ['FCO', 'CIA', 'HAM', 'NUE', 'BER', 'IST', 'DUB']) assert.ok(!WX.SEA.has(c), c);
});

test('sea: forecast for the next 7 days, typical later, nothing inland or in the past', () => {
  const { WX } = load('airports.js', 'common.js', 'weather.js');
  assert.deepStrictEqual(js(WX.seaPlan('AYT', '2026-11-26', '2026-11-30', TODAY)), { mode: 'm', days: ['2026-11-26', '2026-11-27'] });
  assert.equal(WX.seaPlan('AYT', '2026-11-28', '2026-12-01', TODAY).mode, 'y');
  assert.equal(WX.seaPlan('NUE', '2027-07-01', '2027-07-04', TODAY), null);
  assert.equal(WX.seaPlan('AYT', '2026-11-10', '2026-11-12', TODAY), null);
});

test('sea: one forecast call, 3 past years averaged, gaps skipped, nothing asked twice', async () => {
  const calls = [];
  const temp = (yr, j) => yr === 2026 ? (j ? null : 20) : { 2025: 27, 2024: 26, 2023: 25 }[yr];
  const { WX } = load('airports.js', 'common.js', 'weather.js', { fetch: marine(calls, temp), URL });
  const deals = [{ dest: 'AYT', dep: '2026-11-22', ret: '2026-11-25' }, { dest: 'PMI', dep: '2027-07-01', ret: '2027-07-04' }, { dest: 'NUE', dep: '2027-07-01', ret: '2027-07-04' }];
  await WX.loadSea(deals, TODAY);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(u => u.startsWith('https://marine-api.open-meteo.com/')));
  assert.deepStrictEqual(js(WX.sea('AYT', '2026-11-22', '2026-11-25', TODAY)), { t: 20, typ: false });
  assert.deepStrictEqual(js(WX.sea('PMI', '2027-07-01', '2027-07-04', TODAY)), { t: 26, typ: true });
  await WX.loadSea(deals, TODAY);
  assert.equal(calls.length, 4);
});

test('sea: shown next to the weather; a failed sea call leaves the weather badge as it was', async () => {
  const { WX } = load('airports.js', 'common.js', 'weather.js', { fetch: async () => { throw new Error('offline'); }, URL });
  const d = { dest: 'AYT', dep: '2027-07-01', ret: '2027-07-04' }, days = ['2027-07-01', '2027-07-02', '2027-07-03'];
  days.forEach(x => WX.cache.set('c|AYT|' + x, { t: 33, p: 0, cl: 0 }));
  await WX.loadSea([d], TODAY);
  assert.match(WX.badge(d, TODAY), /☀️ ~33°C/);
  assert.doesNotMatch(WX.badge(d, TODAY), /🌊/);
  assert.equal(WX.pauseUntil, 0, 'the weather is not paused');
  days.forEach(x => WX.cache.set('y|AYT|' + x, { t: 26.2 }));
  assert.match(WX.badge(d, TODAY), /☀️ ~33°C <small>typical<\/small> · <span class="sea">🌊 ~26°C/);
  const only = WX.badge({ ...d, dest: 'PMI' }, TODAY);
  assert.doesNotMatch(only, /🌊/);
  days.forEach(x => WX.cache.set('y|PMI|' + x, { t: 25 }));
  assert.match(WX.badge({ ...d, dest: 'PMI' }, TODAY), /><span class="sea">🌊 ~25°C<\/span><\/span>/);   // the weather did not answer
});

/* The top picks and the list below them show the same deals: the second fill() asks nothing new, but must still wait for the answer. */
test('fill: cards whose weather is already being asked are filled too', async () => {
  const slot = () => { const el = { dataset: { wx: 'AYT|2027-07-01|2027-07-04' }, innerHTML: '' }; return { el, querySelectorAll: () => [el] }; };
  const calls = [], air = meteo(calls), sea = marine(calls, () => 26), later = f => async url => { await new Promise(r => setTimeout(r, 20)); return f(url); };
  const { WX } = load('airports.js', 'common.js', 'weather.js', { fetch: url => later(url.includes('marine') ? sea : air)(url), URL });
  const d = [{ dest: 'AYT', dep: '2027-07-01', ret: '2027-07-04' }], list = slot(), picks = slot();
  await Promise.all([WX.fill(list, d), WX.fill(picks, d)]);
  for (const x of [list, picks]) { assert.match(x.el.innerHTML, /☀️ ~30°C/); assert.match(x.el.innerHTML, /🌊 ~26°C/); }
  assert.equal(calls.length, 6);                                      // 3 years of weather + 3 years of sea, asked once
});
