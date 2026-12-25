/* Regressions found while testing the app by hand: server crashes, wrong airline labels, URL parameters, missing airlines. */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { load } = require('./load');
const { ryanairFetch, row } = require('./ryanair-fake');
const server = require('../server.js');

test('a malformed address is refused instead of crashing the server', () => {
  assert.equal(typeof server.resolveFile, 'function');
  assert.strictEqual(server.resolveFile('/%'), null);
  assert.strictEqual(server.resolveFile('/%E0%A4%A'), null);
  assert.strictEqual(server.resolveFile('/serpapi.key'), null);
  assert.strictEqual(server.resolveFile('/server.js'), null);
  assert.strictEqual(server.resolveFile('/../holi-other/index.html'), null);
  assert.strictEqual(server.resolveFile('/'), path.join(__dirname, '..', 'index.html'));
});

test('webp photos (the hero image) are served as images', () => {
  assert.equal(server.TYPES['.webp'], 'image/webp');
});

test('trip details in the page address are cleaned up before use', () => {
  const { H } = load('airports.js', 'common.js');
  const p = s => ({ ...H.urlPatch(new URLSearchParams(s)) });
  assert.deepStrictEqual(p('from=nue&to=ist'), { from: 'NUE', to: 'IST' });
  assert.deepStrictEqual(p('from=c:es&to=any'), { from: 'C:ES', to: 'ANY' });
  assert.deepStrictEqual(p('from=zzz&start=garbage&end=2027-01-05'), { end: '2027-01-05' });   // unknown airport and bad date are ignored
  assert.deepStrictEqual(p('start=2027-13-45'), {});
});

test('a fare without a flight number keeps its own airline, not Ryanair', () => {
  const { H } = load('airports.js', 'common.js');
  assert.equal(H.alOf({ airline: 'PC', outFlight: 'PC' }), 'PC');
  assert.equal(H.alOf({ outFlight: 'W61234' }), 'W6');
  assert.equal(H.alOf({ outFlight: 'FR 7937' }), 'FR');
  assert.equal(H.alOf({}), 'FR');                       // Ryanair fares come without a number
});

test('each destination keeps the cheapest non-Ryanair fare next to a cheaper Ryanair one', () => {
  const { H } = load('airports.js', 'common.js');
  const best = new Map();
  [{ dest: 'SAW', pp: 50, src: 'ryanair' },
   { dest: 'SAW', pp: 90, src: 'kiwi', airline: 'W6' },
   { dest: 'SAW', pp: 80, src: 'kiwi', airline: 'PC' },
   { dest: 'SAW', pp: 70, src: 'kiwi', airline: 'FR' },      // Ryanair resold by Kiwi.com is still Ryanair
   { dest: 'BCN', pp: 60, src: 'kiwi', airline: 'VY' },
   { dest: 'BCN', pp: 99, src: 'kiwi', airline: 'W6' }].forEach(d => H.keepBest(best, d.dest, d));
  assert.equal(best.get('SAW').pp, 50);
  assert.equal(best.get('SAW').alt.airline, 'PC');
  assert.equal(best.get('BCN').airline, 'VY');
  assert.equal(best.get('BCN').alt, undefined);                // the best is not Ryanair: nothing to add
  assert.ok(H.isRyanair({ src: 'ryanair' }) && H.isRyanair({ src: 'kiwi', airline: 'RK' }) && !H.isRyanair({ src: 'kiwi', airline: 'W6' }));
  assert.ok(H.isRyanair({ src: 'kiwi', airline: 'PC', inAirline: 'FR' }));   // a Ryanair leg makes it a Ryanair trip
});

test('opened as a file or inside Streamlit, the page asks the local server at 127.0.0.1:8080', async () => {
  const urls = [];
  const fakeFetch = async u => { urls.push(u); return { ok: true, status: 200, json: async () => ({ ok: true, explore: true }) }; };
  const { NET, EXPLORE } = load('airports.js', 'common.js', { fetch: fakeFetch });   // the test sandbox runs as file:
  await NET.json('/tp/health');
  await NET.json('https://services-api.ryanair.com/x');
  assert.deepStrictEqual(urls, ['http://127.0.0.1:8080/tp/health', 'https://services-api.ryanair.com/x']);
  EXPLORE._ok = null; assert.strictEqual(await EXPLORE.available(), true);
});

test('the local server lets only local pages (file, Streamlit on localhost) read its answers', () => {
  const ok = o => server.corsOrigin(o);
  assert.equal(ok('null'), 'null');                          // a page opened as a file
  assert.equal(ok('http://localhost:8501'), 'http://localhost:8501');   // Streamlit run locally
  assert.equal(ok('http://127.0.0.1:8501'), 'http://127.0.0.1:8501');
  assert.equal(ok('https://evil.example'), null);
  assert.equal(ok('http://localhost.evil.example'), null);
  assert.equal(ok(undefined), null);
});

test('one-route view: the airline filter picks the day\'s other-airline fare or hides the day', () => {
  const { H } = load('airports.js', 'common.js');
  const pc = { price: 80, airline: 'PC', src: 'kiwi' }, w6 = { price: 90, airline: 'W6', src: 'kiwi' };
  const ry = { price: 50, airline: 'FR', src: 'ryanair', alt: pc };
  assert.strictEqual(H.pickFare(ry, {}), ry);                                   // no filter: cheapest
  assert.strictEqual(H.pickFare(ry, { noRyanair: true }), pc);                 // Without Ryanair: the other airline
  assert.strictEqual(H.pickFare({ price: 50, airline: 'FR', src: 'ryanair' }, { noRyanair: true }), null);   // nothing else that day
  assert.strictEqual(H.pickFare(ry, { sel: new Set(['PC']) }), pc);            // ticked Pegasus only
  assert.strictEqual(H.pickFare(ry, { sel: new Set(['W6']) }), null);
  assert.strictEqual(H.pickFare(w6, { noRyanair: true, sel: new Set(['W6']) }), w6);
  assert.strictEqual(H.pickFare(undefined, {}), null);
});

test('Airlines menu: "All airlines" ticks every box; unticking boxes maps back to the filter', () => {
  const { H } = load('airports.js', 'common.js');
  const codes = ['FR', 'PC', 'W6', 'U2'];
  const ticked = st => codes.filter(c => H.alTicked(c, st));
  assert.deepStrictEqual(ticked({ noRyanair: false, sel: new Set() }), codes);                  // All airlines: all ticked
  assert.deepStrictEqual(ticked({ noRyanair: true, sel: new Set() }), ['PC', 'W6', 'U2']);     // Without Ryanair
  let st = H.alFromTicks(codes, codes);                                                          // everything ticked = All
  assert.deepStrictEqual([st.noRyanair, st.sel.size], [false, 0]);
  st = H.alFromTicks(codes, ['PC', 'W6', 'U2']);                                                 // Ryanair unticked = Without Ryanair
  assert.deepStrictEqual([st.noRyanair, st.sel.size], [true, 0]);
  st = H.alFromTicks(codes, ['PC']);                                                             // Pegasus only
  assert.deepStrictEqual([st.noRyanair, [...st.sel]], [true, ['PC']]);
  st = H.alFromTicks(codes, ['FR', 'PC']);
  assert.deepStrictEqual([st.noRyanair, [...st.sel].sort()], [false, ['FR', 'PC']]);
  st = H.alFromTicks(codes, []);                                                                 // nothing ticked: show nothing
  assert.deepStrictEqual(ticked(st), []);
  assert.strictEqual(H.pickFare({ price: 9, airline: 'PC', src: 'kiwi' }, st), null);
});

test('multi-city: the airline filter swaps a Ryanair leg for the same-day other airline, or drops the trip', () => {
  const { H } = load('airports.js', 'common.js');
  const pc = { price: 80, airline: 'PC', src: 'kiwi' };
  const it = { total: 90, legs: [{ price: 40, airline: 'PC', src: 'kiwi', dep: '2027-01-02' }, { price: 50, airline: 'FR', src: 'ryanair', dep: '2027-01-05', alt: { ...pc, dep: '2027-01-05' } }] };
  assert.strictEqual(H.filterTrip(it, {}), it);                                       // no filter: unchanged
  const nr = H.filterTrip(it, { noRyanair: true });
  assert.deepStrictEqual([nr.total, nr.legs[1].airline], [120, 'PC']);
  assert.strictEqual(H.filterTrip({ total: 9, legs: [{ price: 9, airline: 'FR', src: 'ryanair' }] }, { noRyanair: true }), null);
});

test('multi-city: 3 cities in a row (NUE → IST → ATH → FCO → NUE)', async () => {
  const fetch = ryanairFetch({ NUE: [row('NUE', 'IST', '02', 50), row('NUE', 'FCO', '02', 999)], IST: [row('IST', 'ATH', '05', 30)], ATH: [row('ATH', 'FCO', '08', 40)] }, { 'FCO>NUE': { '2027-01-11': 60 } });
  const { MULTI } = load('airports.js', 'common.js', { fetch, URL });
  const r = await MULTI.search({ from: 'NUE', stops: 3, outFrom: '2027-01-01', outTo: '2027-01-03', latest: '2027-01-14', minN: 3, maxN: 5, currency: 'EUR' });
  assert.strictEqual(r.itineraries.length, 1);
  const it = r.itineraries[0];
  assert.deepStrictEqual(Array.from(it.legs, l => l.to), ['IST', 'ATH', 'FCO', 'NUE']);
  assert.deepStrictEqual(Array.from(it.nights), [3, 3, 3]);
  assert.strictEqual(it.total, 180);
});

test('via: a last stop named by the user is checked directly, not only through the list of places from home', async () => {
  const fetch = ryanairFetch({ NUE: [row('NUE', 'IST', '02', 50)], IST: [row('IST', 'FCO', '05', 30)] }, { 'FCO>NUE': { '2027-01-09': 60 } });
  const { MULTI } = load('airports.js', 'common.js', { fetch, URL });
  const r = await MULTI.viaLoop({ from: 'NUE', last: 'FCO', stops: 1, outFrom: '2027-01-01', outTo: '2027-01-03', latest: '2027-01-14', minN: 3, maxN: 5, currency: 'EUR' });
  assert.strictEqual(r.itineraries.length, 1);
  assert.deepStrictEqual(Array.from(r.itineraries[0].legs, l => l.to), ['IST', 'FCO', 'NUE']);
});

test('multi-city: the flight home keeps the cheapest other airline in the whole window, and the filter moves the dates', () => {
  const { H } = load('airports.js', 'common.js');
  const prices = { '2027-01-05': { price: 20, src: 'ryanair', airline: 'FR', dep: '2027-01-05T09:00' },
                   '2027-01-06': { price: 70, src: 'kiwi', airline: 'U2', dep: '2027-01-06T09:00' } };
  const h = H.homeFare(prices, H.parse('2027-01-02'), 3, 5, '2027-01-14');
  assert.deepStrictEqual([h.day, h.airline, h.alt.airline, h.alt.day], ['2027-01-05', 'FR', 'U2', '2027-01-06']);
  const it = { total: 70, start: '2027-01-02', end: '2027-01-05', nights: [3],
    legs: [{ price: 50, airline: 'PC', src: 'kiwi', dep: '2027-01-02T10:00' }, { price: 20, airline: 'FR', src: 'ryanair', dep: '2027-01-05T09:00', alt: { price: 70, airline: 'U2', src: 'kiwi', dep: '2027-01-06T09:00' } }] };
  const f = H.filterTrip(it, { noRyanair: true });
  assert.deepStrictEqual([f.total, f.end, Array.from(f.nights)], [120, '2027-01-06', [4]]);
});

/* "Without Ryanair" used to ask nothing here (no other source had direct one-way fares); now Kiwi.com has them (tests/kiwi-legs.test.js) */
test('multi-city "Without Ryanair" asks Kiwi.com only: not one Ryanair request, and a route Kiwi does not fly has no leg', async () => {
  const { kiwiFetch, its, cities } = require('./kiwi-fake');
  // days from today, so the window is never in the past
  const D = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const month = D(5).slice(0, 8) + '01', win = [D(2), D(9)];
  const ry = ryanairFetch({ NUE: [row('NUE', 'BCN', D(3), 10)] }, { 'BCN>NUE': { [D(7)]: 5 } });
  const fetch = kiwiFetch(name => name.includes('OnePerCity') ? cities([]) : its([]), url => ry(url));
  const { MLEGS } = load('airports.js', 'common.js', { fetch, URL });
  const q = { from: 'NUE', outFrom: D(2), outTo: D(4), currency: 'EUR' };
  assert.strictEqual((await MLEGS.oneWays({ ...q, noRy: true })).length, 0);
  assert.deepStrictEqual(Object.keys(await MLEGS.perDay('BCN', 'NUE', [month], 'EUR', undefined, true, win)), []);
  assert.strictEqual(ry.urls.length, 0, 'no Ryanair request');
  assert.ok(fetch.kiwi.length >= 2, 'Kiwi.com asked for the city list and the days');
  const ow = await MLEGS.oneWays(q);                                   // with Ryanair: the leg is there
  assert.deepStrictEqual(Array.from(ow, x => [x.dest, x.airline, x.pp]), [['BCN', 'FR', 10]]);
  assert.deepStrictEqual(Object.keys(await MLEGS.perDay('BCN', 'NUE', [month], 'EUR', undefined, false, win)), [D(7)]);
});

test('every page script parses (a broken flights.js would leave the page dead)', () => {
  const fs = require('fs'), vm = require('vm');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'js')).filter(f => f.endsWith('.js')))
    assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), { filename: f }), f);
});

/* Pressing Search again restarts the same search: the cancelled first run must not put
   "Could not load flights" on the screen of the second one (multi-city, meet up, my flights). */
test('a search cancelled by the same search again does not show an error', async () => {
  const fs = require('fs'), vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'flights.js'), 'utf8');
  const fn = name => src.slice(src.indexOf(`async function ${name}(`)).match(/^[\s\S]*?\r?\n}\r?\n/)[0];   // a Windows checkout has CRLF
  const cases = [['loadMulti', 'mc', 'MULTI', 'renderMulti', 'mcParams'], ['loadMeet', 'meet', 'MEET', 'renderMeet', 'meetParams'], ['loadLegs', 'mine', 'LEGS', 'renderLegs', 'legsParams']];
  for (const [name, state, api, render, params] of cases) {
    const ctx = { T: { tripType: 'mc' }, isVia: () => false, NET: null, [render]: () => {}, [params]: () => ({ a: 1, b: 'BER', legs: [1], mode: 'mc' }),
      MULTI: null, MEET: null, LEGS: null, AbortController, setTimeout, Promise, Error };
    vm.createContext(ctx);
    vm.runInContext(`var ${state}={key:'',res:null,loading:false,msg:'',err:null};
      const NET={_c:{},begin(ch){ if(this._c[ch]) this._c[ch].abort(); return (this._c[ch]=new AbortController()).signal; }};
      let calls=0;
      ${api}={ viaLoop(){}, search({signal}){ const n=++calls; return new Promise((ok,no)=>{
        if(n===1) signal.addEventListener('abort',()=>setTimeout(()=>no(new Error('cancelled')),0));
        else setTimeout(()=>ok({packages:[],missing:[],routes:[]}),5); }); } };
      ${fn(name)}
      this.run=async()=>{ const first=${name}(); ${state}.key=''; const second=${name}(); await Promise.all([first,second]); return ${state}; };`, ctx);
    const s = await ctx.run();
    assert.strictEqual(s.err, null, name + ' shows an error');
    assert.ok(s.res, name + ' has the result');
    assert.strictEqual(s.loading, false, name);
  }
});

test('broken saved data (not a list / plan without cities) reads as empty, so Hotels and Things load', () => {
  const m = new Map([['heybe.shortlist', '{"a":1}'], ['heybe.thingsCities', '"Rome"'], ['heybe.stayPlan', '{}'], ['heybe.trip', '{}']]);
  const localStorage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  const { H, THINGS, STAYS } = load('airports.js', 'common.js', 'stays.js', 'things.js', { localStorage });
  assert.strictEqual(JSON.stringify(H.list('shortlist')), '[]');
  assert.strictEqual(STAYS.plan(), null);
  assert.doesNotThrow(() => THINGS.cities());
  THINGS.addCity('Seville');
  assert.deepStrictEqual(JSON.parse(m.get('heybe.thingsCities')), ['Seville']);
  assert.doesNotThrow(() => THINGS.removeCity('Seville'));
});
