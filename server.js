/* ============ Heybe — local server ============
   Serves the site at http://localhost:8080 and forwards a few read-only
   Travelpayouts (Aviasales Data API) price requests, adding your API token.
   The token never reaches the browser: it is read from the file
   "travelpayouts.key" next to this script (or the TRAVELPAYOUTS_TOKEN variable).

   Start:  node server.js      (or double-click start.bat)
   Needs:  Node.js 18+ (no packages to install)                                  */
const http = require('http');
const fs = require('fs');
const path = require('path');
const stats = require('./stats.js');

const PORT = +process.env.PORT || 8080;
const ROOT = __dirname;
const KEY_FILE = path.join(ROOT, 'travelpayouts.key');

/* optional: SerpApi key (Google Hotels prices for the stay planner) in serpapi.key */
function serpKey(){
  if (process.env.SERPAPI_KEY) return process.env.SERPAPI_KEY.trim();
  try { return fs.readFileSync(path.join(ROOT, 'serpapi.key'), 'utf8').trim(); } catch (e) { return ''; }
}

function token(){
  if (process.env.TRAVELPAYOUTS_TOKEN) return process.env.TRAVELPAYOUTS_TOKEN.trim();
  try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch (e) { return ''; }
}

/* only these read-only price endpoints are forwarded */
const ALLOWED = ['/aviasales/v3/prices_for_dates', '/aviasales/v3/grouped_prices', '/aviasales/v3/get_latest_prices'];
const cache = new Map();            // url -> {t, status, body}
const CACHE_MS = 10 * 60 * 1000;

const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.webmanifest':'application/manifest+json' };

/* pages opened as a file (Origin: null) or in Streamlit on this computer (http://localhost:<port>) may read the answers */
const corsOrigin = o => (o === 'null' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o || '')) ? o : null;
function send(res, status, body, type, origin){
  const h = { 'Content-Type': type || 'application/json', 'Cache-Control': 'no-store' };
  if (origin) { h['Access-Control-Allow-Origin'] = origin; h['Vary'] = 'Origin'; }
  res.writeHead(status, h); res.end(body); }

/* the request handlers return {status, body} so mcp/holi-mcp.js can reuse them without HTTP */
/* every cache keeps at most 500 answers, dropping the oldest: new keys cost nothing to ask for, so they must not fill the memory */
const CACHE_MAX = 500;
function remember(m, k, v){ m.delete(k); m.set(k, v); while (m.size > CACHE_MAX) m.delete(m.keys().next().value); }
/* SerpApi searches on their way, by cache key: the same search asked again meanwhile (a second tap, the hotel list and the stay planner)
   waits for that one instead of costing a search of its own; a browser giving up does not stop it */
const running = new Map();
function once(ck, fn){ let p = running.get(ck); if (!p) { p = fn().finally(() => running.delete(ck)); running.set(ck, p); } return p; }
/* visitors through the public link (Tailscale Funnel): a few new SerpApi searches an hour, so nobody can empty the month in minutes;
   answers from the cache and the home network do not count */
const LINK_PER_HOUR = 20, linkSent = [];
function linkOk(o){
  if (!o || !o.link) return true;
  const now = Date.now(); while (linkSent.length && now - linkSent[0] > 3600 * 1000) linkSent.shift();
  if (linkSent.length >= LINK_PER_HOUR) return false;
  linkSent.push(now); return true;
}
const LINK_BUSY = { error: 'Too many new price searches through this link in the last hour. Try again later, or use the prices already shown.' };
const out = (status, obj) => ({ status, body: typeof obj === 'string' ? obj : JSON.stringify(obj) });

/* Travelpayouts fares are other people's searches, often days old: a "deal" can be long sold out
   (NUE→VLC 22 Dec 2026, €66 seen 6 days earlier). Heybe shows live prices only, so this source is off. */
const TP_ENABLED = false;
async function tpGet(apiPath, search){                                    // apiPath without the "/tp" prefix
  if (apiPath === '/health') return out(200, { ok: true, token: TP_ENABLED && !!token(), hotels: !!serpKey(), explore: !!serpKey(), freeHotels: true,
    gfree: gfOn(), scrapedo: PAID.scrapedo.ready(), hasdata: PAID.hasdata.ready() });   // live flight prices: free Google Flights, paid backups with credits left
  if (!ALLOWED.includes(apiPath)) return out(404, { error: 'not allowed' });
  if (!TP_ENABLED) return out(410, { error: 'Cached Travelpayouts fares are turned off: Heybe shows live prices only.' });
  const tk = token();
  if (!tk) return out(503, { error: 'No Travelpayouts token. Put it in travelpayouts.key next to server.js.' });
  const target = 'https://api.travelpayouts.com' + apiPath + (search || '');
  const hit = cache.get(target);
  if (hit && Date.now() - hit.t < CACHE_MS) return out(hit.status, hit.body);
  try {
    const r = await fetch(target, { headers: { 'X-Access-Token': tk, 'Accept-Encoding': 'gzip' }, signal: AbortSignal.timeout(15000) });
    const body = await r.text();
    if (r.ok) remember(cache, target, { t: Date.now(), status: r.status, body });
    return out(r.status, body);
  } catch (e) {
    return out(502, { error: 'Travelpayouts unreachable: ' + e.message });
  }
}

/* Google Hotels through SerpApi: one search per city and date range, cached for 1 hour (SerpApi itself keeps a search that long for free).
   Hotel prices are kept no longer than flight prices: 6 hours here and 6 more in the browser showed 12-hour-old prices as live. */
const HOTEL_TTL = 3600 * 1000;
const hotelCache = new Map();
async function hotelSearch(q, o){                                        // q: URLSearchParams with q, ci, co, adults, currency; o.link: through the public link
  const key = serpKey();
  if (!key) return out(503, { error: 'No SerpApi key. Put it in serpapi.key next to server.js.' });
  const p = new URLSearchParams({ engine: 'google_hotels', q: (q.get('q')||'').slice(0,120), check_in_date: q.get('ci')||'', check_out_date: q.get('co')||'',
    adults: String(Math.min(9, +q.get('adults')||2)), currency: (q.get('currency')||'EUR').toUpperCase(), gl: 'de', hl: 'en', rating: '7' });
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  if (!isDate(p.get('check_in_date')) || !isDate(p.get('check_out_date')) || !p.get('q'))
    return out(400, { error: 'q, ci and co are required' });
  if (p.get('check_in_date') < new Date(Date.now() - 864e5).toISOString().slice(0, 10))   // a day's grace for time zones
    return out(400, { error: 'These dates have passed' });              // not a search spent on an old saved trip
  const ck = p.toString(), hit = hotelCache.get(ck);
  if (hit && Date.now() - hit.t < HOTEL_TTL) return out(200, hit.body);
  return once(ck, async () => {
  if (!linkOk(o)) return out(429, LINK_BUSY);
  p.set('api_key', key);
  const back = spend();
  try {
    const r = await fetch('https://serpapi.com/search.json?' + p, { signal: AbortSignal.timeout(25000) });
    const j = await r.json();
    if (!r.ok || j.error) { back(); return out(r.ok ? 502 : r.status, { error: j.error || ('SerpApi ' + r.status) }); }
    // pass on only what the page needs (and never the key): a small photo for the card, big ones and details for the place window
    const props = (j.properties || []).map(h => { const img = h.images || [], night = h.rate_per_night && h.rate_per_night.extracted_lowest;
      const prices = (h.prices || []).map(x => ({ source: x.source, night: x.rate_per_night && x.rate_per_night.extracted_lowest }))
        .filter(x => x.source && x.night > 0).sort((a, b) => a.night - b.night);
      return { name: h.name, type: h.type, link: h.link || null, description: h.description || '',
        token: /^[\w-]{8,300}$/.test(h.property_token || '') ? h.property_token : null,      // the place on Google Hotels: Book finds its offers
        night, total: h.total_rate && h.total_rate.extracted_lowest,
        rating: h.overall_rating || null, reviews: h.reviews || 0, stars: h.extracted_hotel_class || null,
        image: img[0] && (img[0].thumbnail || img[0].original_image) || null,
        photos: img.map(x => x && (x.original_image || x.thumbnail)).filter(Boolean).slice(0, 8),
        gps: h.gps_coordinates || null, amenities: (h.amenities || []).slice(0, 12),
        source: prices[0] && prices[0].night === night ? prices[0].source : null,   // the site of the price shown (Google's first-named site often was not)
        checkIn: h.check_in_time || null, checkOut: h.check_out_time || null, locationRating: h.location_rating || null,
        prices: prices.slice(0, 4),
        nearby: (h.nearby_places || []).filter(n => n && n.name).slice(0, 3)
          .map(n => { const t = (n.transportations || [])[0]; return { name: n.name, how: t ? [t.type, t.duration].filter(Boolean).join(' ') : '' }; }) }; });
    const body = JSON.stringify({ ok: true, at: Date.now(), properties: props });   // at: when the prices were asked
    remember(hotelCache, ck, { t: Date.now(), body });
    return out(200, body);
  } catch (e) { back(); return out(502, { error: 'SerpApi unreachable: ' + e.message }); }
  });
}

/* Free hotel and hostel prices, no key needed: Wikidata turns the city name into its TripAdvisor place id,
   Xotelo lists the places there and gives each one's nightly rate on the booking sites. Cached for 1 hour (HOTEL_TTL). */
const freeCache = new Map(), freePlace = new Map();
const XO_CUR = ['USD', 'GBP', 'EUR', 'CAD', 'CHF', 'AUD', 'JPY', 'CNY', 'INR', 'THB', 'BRL', 'HKD', 'RUB', 'BZD'];
const BOOKABLE = /^(booking|agoda|hotels|expedia)(\.com)?$/i;                // sites whose search Book opens (HOTEL_SITES in js/common.js)
async function getJson(url, ms){
  const r = await fetch(url, { headers: { 'User-Agent': 'heybe-trip-planner/1.0' }, signal: AbortSignal.timeout(ms) });
  return r.json();
}
/* TripAdvisor place ids of the cities people fly to most; each one was checked against Xotelo (its hotels are in that city) */
const TA_PLACE = { lisbon:189158, porto:189180, faro:189116, madrid:187514, barcelona:187497, palmademallorca:187463, mallorca:187463, malaga:187438,
  alicante:1064230, valencia:187529, seville:187443, sevilla:187443, ibiza:187460, rome:187791, milan:187849, venice:187870, naples:187785, bologna:187801,
  bergamo:187830, pisa:187899, florence:187895, paris:187147, nice:187234, marseille:187253, london:186338, manchester:187069, edinburgh:186525,
  dublin:186605, amsterdam:188590, brussels:188644, berlin:187323, munich:187309, hamburg:187331, nuremberg:187310, nurnberg:187310, frankfurt:187337,
  cologne:187371, vienna:190454, prague:274707, budapest:274887, krakow:274772, warsaw:274856, gdansk:274725, athens:189400, thessaloniki:189473,
  sofia:294452, bucharest:294458, zagreb:294454, split:295370, dubrovnik:295371, belgrade:294472, tirana:294446, sarajevo:294450, skopje:295110,
  istanbul:293974, antalya:297962, izmir:298006, bodrum:298658, marmaris:298033, ankara:298656, copenhagen:189541, stockholm:189852, oslo:190479,
  helsinki:189934, riga:274967, vilnius:274951, tallinn:274958, valletta:190328, malta:190328, marrakech:293734, zurich:188113, geneva:188057,
  larnaca:190379, paphos:190384, tbilisi:294195, baku:293934, dubai:295424 };
const plain = s => String(s).toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[^a-z]/g, '');
/* -> { key, checked }: checked = from the table above; a Wikidata match is checked against the hotel list later */
async function tripadvisorPlace(city){
  const k = plain(city) || 'raw:' + city.toLowerCase();                  // Москва and Αθήνα have no a–z letters: never one shared key
  if (TA_PLACE[k]) return { key: 'g' + TA_PLACE[k], checked: true };
  if (freePlace.has(k)) return freePlace.get(k);
  const wd = 'https://www.wikidata.org/w/api.php?';
  const s = await getJson(wd + new URLSearchParams({ action: 'wbsearchentities', search: city, language: 'en', type: 'item', limit: '5', format: 'json' }), 10000);
  if (s.error) throw new Error('Wikidata: ' + (s.error.info || s.error.code || 'error'));   // not "no such place": ask again next time
  const ids = (s.search || []).map(x => x.id);
  let key = null;
  if (ids.length) {
    const e = await getJson(wd + new URLSearchParams({ action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels', languages: 'en', format: 'json' }), 10000);
    if (e.error) throw new Error('Wikidata: ' + (e.error.info || e.error.code || 'error'));
    for (const id of ids) {                                               // first match that is a place on TripAdvisor
      const en = e.entities && e.entities[id], c = en && en.claims && en.claims.P3134;
      const m = String(c && c[0] && c[0].mainsnak && c[0].mainsnak.datavalue && c[0].mainsnak.datavalue.value || '').match(/^g?(\d+)$/);
      // its English name too: "Wien" and "Viyana" are "Vienna" on TripAdvisor's pages
      if (m) { key = { key: 'g' + m[1], checked: false, en: plain(en.labels && en.labels.en && en.labels.en.value || '') }; break; }
    }
  }
  remember(freePlace, k, key);
  return key;
}
/* the centre of a city (OpenStreetMap Nominatim), for the stay map; cached, since Nominatim asks for few requests */
const geoCache = new Map();
async function cityGeo(q){
  const city = (q.get('q') || '').trim().slice(0, 80), k = city.toLowerCase();
  if (!city) return out(400, { error: 'q is required' });
  if (!geoCache.has(k)) {
    try {
      const r = await getJson('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q: city, format: 'json', limit: '1' }), 10000);
      const g = Array.isArray(r) && r[0], lat = g ? +g.lat : NaN, lon = g ? +g.lon : NaN;
      remember(geoCache, k, Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : { lat: null, lon: null });
    } catch (e) { return out(502, { error: 'City lookup failed' }); }       // not cached: try again next time
  }
  return out(200, { ok: true, ...geoCache.get(k) });
}
async function hotelFree(q){                                             // q: URLSearchParams with q (city), ci, co, adults, currency
  const city = (q.get('q') || '').trim().slice(0, 80), ci = q.get('ci') || '', co = q.get('co') || '';
  const cur = (q.get('currency') || 'EUR').toUpperCase(), adults = String(Math.min(9, Math.max(1, +q.get('adults') || 2)));
  const limit = Math.min(18, Math.max(3, +q.get('limit') || 18));        // fewer rate lookups for a quick "cheapest night" check
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!city || !isDate(ci) || !isDate(co) || co <= ci) return out(400, { error: 'q, ci and co are required; co must be after ci' });
  const empty = out(200, { ok: true, properties: [] });
  if (!XO_CUR.includes(cur)) return empty;                                // this source has no prices in that currency
  const hotelsOnly = q.get('kind') === 'hotel';                           // a country's cities are compared on hotels, not hostel beds
  const ck = [city.toLowerCase(), ci, co, adults, cur, limit, hotelsOnly ? 'h' : ''].join('|'), hit = freeCache.get(ck);
  if (hit && Date.now() - hit.t < HOTEL_TTL) return out(200, hit.body);
  try {
    const place = await tripadvisorPlace(city);
    if (!place) return empty;
    const xo = 'https://data.xotelo.com/api/';
    const l = await getJson(xo + 'list?' + new URLSearchParams({ location_key: place.key, limit: '60', sort: 'best_value' }), 15000);
    if (l.error || !l.result) return out(502, { error: (l.error && l.error.message) || 'Xotelo list failed' });
    // a Wikidata match can be a different place with the same name: the hotel pages must name this city
    const names = [plain(city), place.en].filter(Boolean);
    if (!place.checked && names.length && !(l.result.list || []).slice(0, 3).some(h => { const t = plain(String(h.url).split('-Reviews-')[1] || ''); return names.some(n => t.includes(n)); })) return empty;   // no a–z name at all: nothing to compare
    // every hostel on the list (they are few) and the best-value hotels: `limit` (18) rate lookups at most
    const all = l.result.list || [], isHostel = h => /hostel/i.test(h.accommodation_type || '');
    const picked = (hotelsOnly ? all.filter(h => !isHostel(h)) : [...all.filter(isHostel).slice(0, 8), ...all.filter(h => !isHostel(h))]).slice(0, limit);
    const nights = Math.round((Date.parse(co) - Date.parse(ci)) / 864e5);
    const props = []; let failed = 0;
    for (let i = 0; i < picked.length; i += 9) props.push(...await Promise.all(picked.slice(i, i + 9).map(async h => {
      let best = null; const rates = [];
      try {
        const r = await getJson(xo + 'rates?' + new URLSearchParams({ hotel_key: h.key, chk_in: ci, chk_out: co, currency: cur, adults }), 12000);
        if (r.error || !r.result) throw new Error('no rates');            // Xotelo answers its errors as JSON
        const all = (r.result && r.result.rates || []).filter(x => x.rate > 0).map(x => ({ n: x.rate + (x.tax || 0), name: x.name }));
        all.forEach(x => rates.push({ source: x.name, night: Math.round(x.n) }));
        // the price shown is the cheapest on a site Book can open (Prestigia, ZenHotels... have no search link): else the cheapest
        const low = l => l.reduce((a, x) => !a || x.n < a.n ? x : a, null);
        best = low(all.filter(x => BOOKABLE.test(String(x.name || '')))) || low(all);
      } catch (e) { failed++; }                                           // no rate: the place is still listed, without a price
      const rs = h.review_summary || {};
      return { name: h.name, type: h.accommodation_type || 'Hotel', link: h.url || null, description: '',
        night: best ? Math.round(best.n) : null, total: best ? Math.round(best.n * nights) : null,
        rating: rs.rating || null, reviews: rs.count || 0, stars: null, image: h.image || null, photos: h.image ? [h.image] : [],
        gps: h.geo || null, amenities: [], source: best ? best.name : null,
        prices: rates.filter(x => x.source).sort((a, b) => a.night - b.night).slice(0, 4) };
    })));
    const body = JSON.stringify({ ok: true, at: Date.now(), properties: props });   // at: when the prices were asked
    if (failed * 2 <= picked.length) remember(freeCache, ck, { t: Date.now(), body });   // most lookups failed (a timeout, a rate limit): ask again next time
    return out(200, body);
  } catch (e) { return out(502, { error: 'Free hotel search unreachable: ' + e.message }); }
}

/* Countries of the cities in TA_PLACE: [name shown, cities, other names it goes by (English, Turkish, local)] */
const COUNTRIES = [
  ['Portugal', ['Lisbon', 'Porto', 'Faro'], 'portekiz'],
  ['Spain', ['Madrid', 'Barcelona', 'Palma de Mallorca', 'Malaga', 'Alicante', 'Valencia', 'Seville', 'Ibiza'], 'ispanya espana'],
  ['Italy', ['Rome', 'Milan', 'Venice', 'Naples', 'Bologna', 'Bergamo', 'Pisa', 'Florence'], 'italya italia'],
  ['France', ['Paris', 'Nice', 'Marseille'], 'fransa'],
  ['United Kingdom', ['London', 'Manchester', 'Edinburgh'], 'uk england britain greatbritain ingiltere birlesikkrallik'],
  ['Ireland', ['Dublin'], 'irlanda'],
  ['Netherlands', ['Amsterdam'], 'holland hollanda nederland'],
  ['Belgium', ['Brussels'], 'belcika'],
  ['Germany', ['Berlin', 'Munich', 'Hamburg', 'Nuremberg', 'Frankfurt', 'Cologne'], 'almanya deutschland'],
  ['Austria', ['Vienna'], 'avusturya osterreich'],
  ['Czechia', ['Prague'], 'czechrepublic cekya cekcumhuriyeti'],
  ['Hungary', ['Budapest'], 'macaristan'],
  ['Poland', ['Krakow', 'Warsaw', 'Gdansk'], 'polonya polska'],
  ['Greece', ['Athens', 'Thessaloniki'], 'yunanistan'],
  ['Bulgaria', ['Sofia'], 'bulgaristan'],
  ['Romania', ['Bucharest'], 'romanya'],
  ['Croatia', ['Zagreb', 'Split', 'Dubrovnik'], 'hirvatistan hrvatska'],
  ['Serbia', ['Belgrade'], 'sirbistan'],
  ['Albania', ['Tirana'], 'arnavutluk'],
  ['Bosnia and Herzegovina', ['Sarajevo'], 'bosnia bosna bosnahersek'],
  ['North Macedonia', ['Skopje'], 'macedonia makedonya kuzeymakedonya'],
  ['Türkiye', ['Istanbul', 'Antalya', 'Izmir', 'Bodrum', 'Marmaris', 'Ankara'], 'turkey'],
  ['Denmark', ['Copenhagen'], 'danimarka'],
  ['Sweden', ['Stockholm'], 'isvec'],
  ['Norway', ['Oslo'], 'norvec'],
  ['Finland', ['Helsinki'], 'finlandiya'],
  ['Latvia', ['Riga'], 'letonya'],
  ['Lithuania', ['Vilnius'], 'litvanya'],
  ['Estonia', ['Tallinn'], 'estonya'],
  ['Malta', ['Valletta'], ''],
  ['Morocco', ['Marrakech'], 'fas'],
  ['Switzerland', ['Zurich', 'Geneva'], 'isvicre schweiz'],
  ['Cyprus', ['Larnaca', 'Paphos'], 'kibris'],
  ['Georgia', ['Tbilisi'], 'gurcistan'],
  ['Azerbaijan', ['Baku'], 'azerbaycan'],
  ['United Arab Emirates', ['Dubai'], 'uae bae birlesikarapemirlikleri'],
];
/* a country name in any of its spellings -> { country, cities }, or null */
function countryCities(name){
  const k = plain(name || '');
  const c = k && COUNTRIES.find(([n, , alt]) => plain(n) === k || alt.split(' ').includes(k));
  return c ? { country: c[0], cities: c[1] } : null;
}
/* every city of a country with a quick price check: cheapest and typical (median) night, cheapest typical first */
async function hotelCountry(q, search = hotelFree){
  const ci = q.get('ci') || '', co = q.get('co') || '', isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!isDate(ci) || !isDate(co) || co <= ci) return out(400, { error: 'ci and co are required; co must be after ci' });
  const c = countryCities((q.get('q') || '').slice(0, 80));
  if (!c) return out(200, { ok: true, country: null, cities: [] });
  const cities = [], ats = [];
  for (let i = 0; i < c.cities.length; i += 3) cities.push(...await Promise.all(c.cities.slice(i, i + 3).map(async city => {
    const p = new URLSearchParams(q); p.set('q', city); p.set('limit', '6');   // 6 rate look-ups a city keeps a whole country quick
    p.set('kind', 'hotel');                                               // the same kind of place in every city (hostel beds made Faro "cheapest")
    let n = [];
    try { const r = await search(p); if (r.status === 200) { const j = JSON.parse(r.body); if (j.at) ats.push(j.at);
      n = (j.properties || []).filter(x => x.rating == null || x.rating >= 3.5).map(x => x.night).filter(x => x > 0).sort((a, b) => a - b); } }   // the city list's 3.5 cut
    catch (e) {}                                                          // one city failing still shows the others
    const m = n.length >> 1;
    return { city, cheapest: n.length ? n[0] : null, typical: n.length ? Math.round(n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2) : null, priced: n.length };
  })));
  cities.sort((a, b) => (a.typical == null) - (b.typical == null) || a.typical - b.typical);
  return out(200, { ok: true, country: c.country, cities, at: ats.length ? Math.min(...ats) : Date.now() });
}

/* Live fares for every airline on one date or date pair, free first:
   1. Google Flights itself, no key (its page carries the results, as the open-source fast-flights library reads them);
   2. SerpApi google_flights (250 searches a month); 3. Scrape.do (1,000 free credits a month, 10 a search);
   4. HasData (1,000 free credits a month, 15 a search). free=1 asks only the free source: the page offers the paid ones itself.
   One answer per search, kept an hour, whichever source gave it. */
const flightCache = new Map();
const sleep = ms => new Promise(r => setTimeout(r, ms));
function readKey(env, file){
  if (process.env[env]) return process.env[env].trim();
  try { return fs.readFileSync(path.join(ROOT, file), 'utf8').trim(); } catch (e) { return ''; }
}
const scrapedoKey = () => readKey('SCRAPEDO_KEY', 'scrapedo.key'), hasdataKey = () => readKey('HASDATA_KEY', 'hasdata.key');

/* the tfs search Google Flights reads from its address: a protobuf (fast-flights' flights.proto). Info: data=3 (one FlightData a way),
   passengers=8 (packed, 1 adult / 2 child each), seat=9 (1 economy … 4 first), trip=19 (1 round trip, 2 one way).
   FlightData: date=2, max_stops=5, from_airport=13, to_airport=14 (Airport: code=2). */
const pbVarint = n => { const b = []; do { const x = n % 128; n = Math.floor(n / 128); b.push(n ? x | 128 : x); } while (n); return b; };
const pbInt = (field, v) => Buffer.from([...pbVarint(field * 8), ...pbVarint(v)]);
const pbBytes = (field, buf) => Buffer.concat([Buffer.from([...pbVarint(field * 8 + 2), ...pbVarint(buf.length)]), buf]);
const pbStr = (field, s) => pbBytes(field, Buffer.from(s, 'utf8'));
function gfTfs(s){                                                        // s: { from, to, dep, ret?, adults, children, seat, direct }
  const way = (date, a, b) => pbBytes(3, Buffer.concat([pbStr(2, date), ...(s.direct ? [pbInt(5, 0)] : []), pbBytes(13, pbStr(2, a)), pbBytes(14, pbStr(2, b))]));
  const pax = [...Array(s.adults).fill(1), ...Array(s.children || 0).fill(2)];
  return Buffer.concat([way(s.dep, s.from, s.to), ...(s.ret ? [way(s.ret, s.to, s.from)] : []),
    pbBytes(8, Buffer.from(pax.flatMap(pbVarint))), pbInt(9, s.seat || 1), pbInt(19, s.ret ? 1 : 2)]).toString('base64');
}
/* the same search on Google Flights, for "Book on Google Flights" (tfu=EgQIABABIgA in the request: every flight with its price) */
const gfLink = (s, extra) => 'https://www.google.com/travel/flights?' + new URLSearchParams({ tfs: gfTfs(s), hl: 'en', ...extra, curr: s.cur });

/* the results in the page's "ds:1" data: itineraries in [2][0] (best) and [3][0] (others), each [flight, [[, price]]];
   flight: [0] airline code, [1] airline names, [2] legs, [9] minutes. Leg: [3] from, [6] to, [8]/[10] time [h, m] (zeros left out),
   [20]/[21] date [y, m, d], [22] [airline code, number, , airline]. [5] price insights: [, [, lowest], …, [, typical low], [, typical high]]. */
function gfParse(html){
  const at = html.search(/<script class="ds:1"[^>]*>/);
  if (at < 0) throw new Error(/consent\.google|Before you continue/i.test(html) ? 'consent page' : /unusual traffic|google\.com\/sorry|captcha/i.test(html) ? 'captcha page' : 'no results data in the page');
  const js = html.slice(at, html.indexOf('</script>', at));
  if (/errorHasStatus:\s*true/.test(js)) throw new Error('Google answered with an error');
  let data = js.slice(js.indexOf('data:') + 5);
  data = data.slice(0, data.includes(', sideChannel') ? data.lastIndexOf(', sideChannel') : data.lastIndexOf(','));
  const p = JSON.parse(data);
  if (!Array.isArray(p)) throw new Error('unexpected results data');
  const two = n => String(n || 0).padStart(2, '0');
  const when = (d, t) => Array.isArray(d) && d.length === 3 ? `${d[0]}-${two(d[1])}-${two(d[2])} ${two(t && t[0])}:${two(t && t[1])}` : null;
  const flights = [], seen = new Set();
  for (const k of [p[2], p[3]].flatMap(g => Array.isArray(g) && Array.isArray(g[0]) ? g[0] : [])) {
    const f = Array.isArray(k) && k[0], price = Array.isArray(k[1]) && Array.isArray(k[1][0]) ? k[1][0][1] : null;
    if (!Array.isArray(f) || !Array.isArray(f[2]) || !f[2].length || !(price > 0)) continue;   // an itinerary can come without a fare
    const legs = f[2].map(l => { const n = Array.isArray(l[22]) ? l[22] : [];
      return { from: l[3] || null, to: l[6] || null, dep: when(l[20], l[8]), arr: when(l[21], l[10]),
        airline: n[3] || (Array.isArray(f[1]) && f[1][0]) || null, no: n[0] && n[1] ? n[0] + ' ' + n[1] : null }; });
    const id = price + '|' + legs.map(l => l.no + l.dep).join();
    if (seen.has(id)) continue; seen.add(id);
    const code = /^[A-Z0-9]{2}$/.test(f[0] || '') ? f[0] : null;
    flights.push({ price, duration: f[9] > 0 ? f[9] : null, stops: legs.length - 1,
      airlines: [...new Set(legs.map(l => l.airline).filter(Boolean))],
      logo: code ? `https://www.gstatic.com/flights/airline_logos/70px/${code}.png` : null, legs });
  }
  flights.sort((a, b) => a.price - b.price);
  const pi = Array.isArray(p[5]) ? p[5] : [], v = i => Array.isArray(pi[i]) && pi[i][1] > 0 ? pi[i][1] : null;
  const lo = v(4), hi = v(5), low = flights.length ? flights[0].price : v(1);
  const typical = lo && hi && hi >= lo ? [lo, hi] : null;
  return { flights, typical, level: typical && low ? (low < lo ? 'low' : low > hi ? 'high' : 'typical') : null };
}

/* gentle with Google: one request at a time server-wide, 1.5 s apart; after 3 failures in a row, none for 30 minutes */
const GF = { gap: 1500, retryWait: 3000, timeout: 20000, failMax: 3, pause: 30 * 60 * 1000, missFor: 10 * 60 * 1000, queueMax: 3, log: m => console.log(m) };
const GF_HEADERS = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9',
  cookie: 'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg' };       // "reject all" consent: else the EU consent page (302)
const gf = { tail: Promise.resolve(), lastEnd: 0, queued: 0, fails: 0, pausedUntil: 0, miss: new Map() };   // miss: search -> when it last failed
const gfOn = () => !process.env.NO_GFREE && Date.now() >= gf.pausedUntil;
function gfSlot(fn){
  if (gf.queued >= GF.queueMax) return Promise.resolve({ busy: true });  // waiting longer than the page does helps nobody
  gf.queued++;
  const run = gf.tail.then(async () => {
    const wait = gf.lastEnd + GF.gap - Date.now(); if (wait > 0) await sleep(wait);
    try { return await fn(); } finally { gf.lastEnd = Date.now(); gf.queued--; } });
  gf.tail = run.catch(() => {});
  return run;
}
async function gfGet(url, hops = 1){
  const r = await fetch(url, { headers: GF_HEADERS, redirect: 'manual', signal: AbortSignal.timeout(GF.timeout) });
  const where = r.headers && r.headers.get ? r.headers.get('location') || '' : '', next = where && new URL(where, url).href;
  if (r.status >= 300 && r.status < 400 && hops && /^https:\/\/www\.google\.com\/travel\/flights[/?]/.test(next)) return gfGet(next, hops - 1);   // its own address for the search
  if (r.status >= 300) throw new Error('HTTP ' + r.status + (/consent\.google/.test(where) ? ' (consent page)' : /\/sorry\//.test(where) ? ' (captcha page)' : ''));
  return gfParse(await r.text());
}
/* -> { ok, flights, … } | { fail: reason }; a search that failed is not asked again for 10 minutes (the paid ones are then next) */
function gfSearch(ck, s){
  if (!gfOn()) return Promise.resolve({ fail: process.env.NO_GFREE ? 'off' : 'paused' });
  if (Date.now() - (gf.miss.get(ck) || -Infinity) < GF.missFor) return Promise.resolve({ fail: 'failed a moment ago' });
  return once('gf:' + ck, async () => {
    try {
      const res = await gfSlot(async () => {
        const url = gfLink(s, { tfu: 'EgQIABABIgA' }), t0 = Date.now();
        let r = await gfGet(url);
        if (!r.flights.length && Date.now() - t0 < GF.timeout / 2) { await sleep(GF.retryWait); r = await gfGet(url); }   // Google sometimes answers empty
        return r;
      });
      if (res.busy) return { fail: 'busy' };
      gf.fails = 0;                                                       // empty twice is Google's "no flights" (a page like any other)
      return { ok: true, ...res, link: gfLink(s), ttl: res.flights.length ? 0 : GF.missFor };   // "no flights" kept 10 minutes, in case it was a hiccup
    } catch (e) {
      remember(gf.miss, ck, Date.now());
      if (++gf.fails >= GF.failMax) { gf.pausedUntil = Date.now() + GF.pause; gf.fails = 0; }
      GF.log(`Google Flights (free) ${s.from}-${s.to} ${s.dep}: ${e.message}${gf.pausedUntil > Date.now() ? ' (paused for 30 minutes)' : ''}`);
      return { fail: e.message };
    }
  });
}

/* the paid sources' itineraries: SerpApi and Scrape.do (snake_case) and HasData (camelCase) -> the page's rows */
const hhmm = t => { const m = /^(\d{4}-\d{2}-\d{2}) (\d{1,2}):(\d{2})/.exec(t || ''); return m ? `${m[1]} ${m[2].padStart(2, '0')}:${m[3]}` : t || null; };   // "2026-10-26 7:20"
function itineraries(lists){
  return lists.flatMap(l => Array.isArray(l) ? l : []).filter(f => f && f.price > 0).map(f => { const legs = Array.isArray(f.flights) ? f.flights : [];
    const A = l => l.departure_airport || l.departureAirport || {}, B = l => l.arrival_airport || l.arrivalAirport || {};
    return { price: f.price, duration: f.total_duration || f.totalDuration || null, stops: Math.max(0, legs.length - 1),
      airlines: [...new Set(legs.map(l => l.airline).filter(Boolean))],
      logo: legs[0] && (legs[0].airline_logo || legs[0].airlineLogo) || f.airline_logo || f.airlineLogo || null,
      legs: legs.map(l => ({ from: A(l).id || null, to: B(l).id || null, dep: hhmm(A(l).time), arr: hhmm(B(l).time), airline: l.airline || null, no: l.flight_number || l.flightNumber || null })) }; });
}
const NO_FLIGHTS = /hasn't returned any results|returned no flights|no flights found|no results/i;   // a sure "nothing flies": not worth another source
/* Scrape.do and HasData: free credits counted here each calendar month (in memory), never past them */
const PAID_FREE = { scrapedo: 100, hasdata: 66 };
const paidUsed = { month: '', scrapedo: 0, hasdata: 0 };
function credits(name){ const m = new Date().toISOString().slice(0, 7);
  if (paidUsed.month !== m) Object.assign(paidUsed, { month: m, scrapedo: 0, hasdata: 0 });
  return PAID_FREE[name] - paidUsed[name]; }
function useCredit(name){ paidUsed[name]++; let done = false; return () => { if (!done) { done = true; paidUsed[name]--; } }; }
const PAID = {
  serpapi: { ready: () => !!serpKey() && !(leftNow() != null && leftNow() <= 0), async ask(s){
    const p = new URLSearchParams({ engine: 'google_flights', departure_id: s.from, arrival_id: s.to, outbound_date: s.dep, type: s.ret ? '1' : '2',
      adults: String(s.adults), currency: s.cur, hl: 'en', gl: 'de' });
    if (s.children) p.set('children', String(s.children));               // child fares, not adults'
    if (s.ret) p.set('return_date', s.ret);
    if (s.seat > 1) p.set('travel_class', String(s.seat));
    if (s.direct) p.set('stops', '1');
    p.set('api_key', serpKey());
    const back = spend();
    try {
      const r = await fetch('https://serpapi.com/search.json?' + p, { signal: AbortSignal.timeout(30000) });
      const j = await r.json();
      if (!r.ok || j.error) { back(); return { status: r.ok ? 502 : r.status, error: j.error || ('SerpApi ' + r.status) }; }
      const pi = j.price_insights || {};
      return { ok: true, flights: itineraries([j.best_flights, j.other_flights]), link: j.search_metadata && j.search_metadata.google_flights_url,
        level: pi.price_level, typical: pi.typical_price_range };
    } catch (e) { back(); return { status: 502, error: 'SerpApi unreachable: ' + e.message }; }
  } },
  scrapedo: { ready: () => !!scrapedoKey() && credits('scrapedo') > 0, async ask(s){        // https://scrape.do/documentation/google-scraper-api/flights/
    const p = new URLSearchParams({ token: scrapedoKey(), departure_id: s.from, arrival_id: s.to, outbound_date: s.dep, type: s.ret ? '1' : '2',
      adults: String(s.adults), currency: s.cur, hl: 'en', gl: 'de' });
    if (s.children) p.set('children', String(s.children));
    if (s.ret) p.set('return_date', s.ret);
    if (s.seat > 1) p.set('travel_class', String(s.seat));
    if (s.direct) p.set('stops', '1');
    const back = useCredit('scrapedo');                                   // a timeout may still have cost credits: only its error answers give them back
    try {
      const r = await fetch('https://api.scrape.do/plugin/google/flights?' + p, { signal: AbortSignal.timeout(30000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) { back(); return { status: r.ok ? 502 : r.status, error: 'Scrape.do: ' + (j.error || r.status) }; }
      const pi = j.price_insights || {};
      return { ok: true, flights: itineraries([j.best_flights, j.other_flights]), level: pi.price_level, typical: pi.typical_price_range };
    } catch (e) { return { status: 502, error: 'Scrape.do unreachable: ' + e.message }; }
  } },
  hasdata: { ready: () => !!hasdataKey() && credits('hasdata') > 0, async ask(s){          // https://docs.hasdata.com/apis/google-travel/flights
    const p = new URLSearchParams({ departureId: s.from, arrivalId: s.to, outboundDate: s.dep, type: s.ret ? 'roundTrip' : 'oneWay',
      adults: String(s.adults), currency: s.cur, hl: 'en', gl: 'de' });
    if (s.children) p.set('children', String(s.children));
    if (s.ret) p.set('returnDate', s.ret);
    if (s.seat > 1) p.set('travelClass', ['', 'economy', 'premiumEconomy', 'business', 'first'][s.seat]);
    if (s.direct) p.set('stops', 'nonStop');
    const back = useCredit('hasdata');
    try {
      const r = await fetch('https://api.hasdata.com/scrape/google/flights?' + p, { headers: { 'x-api-key': hasdataKey() }, signal: AbortSignal.timeout(30000) });
      const j = await r.json().catch(() => ({}));
      const err = j.error || (Array.isArray(j.errors) && j.errors.length && (j.errors[0].message || JSON.stringify(j.errors[0])));
      if (!r.ok || err) { back(); return { status: r.ok ? 502 : r.status, error: 'HasData: ' + (err || r.status) }; }
      const pi = j.priceInsights || {};
      return { ok: true, flights: itineraries([j.bestFlights, j.otherFlights, j.allFlights]), level: pi.priceLevel, typical: pi.typicalPriceRange };
    } catch (e) { return { status: 502, error: 'HasData unreachable: ' + e.message }; }
  } },
};
const paidReady = () => Object.values(PAID).some(x => x.ready());
/* the order of the paid ones: SerpApi first, unless its last searches are needed for hotels (no other source has Google Hotels) */
function paidOrder(){
  const left = leftNow(), low = left != null && left < BOOK_RESERVE;
  return (low ? ['scrapedo', 'hasdata', 'serpapi'] : ['serpapi', 'scrapedo', 'hasdata']).filter(n => PAID[n].ready());
}

async function flightLive(q, o){                                         // q: URLSearchParams with from, to, dep, ret?, adults, children?, currency, cabin?, direct?, free?
  const from = (q.get('from') || '').toUpperCase(), to = (q.get('to') || '').toUpperCase(), dep = q.get('dep') || '', ret = q.get('ret') || '';
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v), isAp = v => /^[A-Z]{3}$/.test(v);
  if (!isAp(from) || !isAp(to) || !isDate(dep) || (ret && (!isDate(ret) || ret < dep)))
    return out(400, { error: 'from, to (airport codes) and dep are required; ret must be after dep' });
  const adults = Math.max(1, Math.floor(+q.get('adults') || 1)), children = Math.max(0, Math.floor(+q.get('children') || 0));
  if (adults + children > 9) return out(400, { error: 'Google Flights prices at most 9 travellers at once' });   // not 9 priced and labelled for 10
  const cur = (q.get('currency') || 'EUR').toUpperCase().slice(0, 3);
  if (!/^[A-Z]{3}$/.test(cur)) return out(400, { error: 'currency must be a 3-letter code' });
  const s = { from, to, dep, ret, adults, children, cur, seat: { premium_economy: 2, business: 3, first: 4 }[q.get('cabin')] || 1, direct: q.get('direct') === '1' };
  const ck = [from, to, dep, ret, adults, children, cur, s.seat, s.direct ? 'd' : ''].join('|');
  const cached = () => { const hit = flightCache.get(ck); return hit && Date.now() - hit.t < (hit.ttl || 3600 * 1000) ? out(200, hit.body) : null; };
  const answer = (r, source) => { const body = JSON.stringify({ ok: true, flights: r.flights.sort((a, b) => a.price - b.price), roundTrip: !!ret,
    link: r.link || gfLink(s), level: r.level || null, typical: Array.isArray(r.typical) ? r.typical : null, at: Date.now(), source });   // at: when the prices were asked
    remember(flightCache, ck, { t: Date.now(), body, ttl: r.ttl }); return out(200, body); };
  const hit = cached(); if (hit) return hit;
  const g = await gfSearch(ck, s);
  if (g.ok) return cached() || answer(g, 'google');                       // the same search asked at once: one answer for all
  if (q.get('free') === '1')                                             // never a paid search: the page offers them with a button
    return out(503, { error: g.fail === 'busy' ? 'Google Flights is busy with other searches. Try again in a moment.'
      : g.fail === 'paused' ? 'Free Google Flights prices are paused for a while.' : g.fail === 'off' ? 'Free Google Flights prices are turned off on this server.'
      : 'Google Flights did not answer the free search.', paid: paidReady() });
  return once('paid:' + ck, async () => {
    const again = cached(); if (again) return again;                       // answered while this one waited
    const order = paidOrder();
    if (!order.length) return out(503, { error: (process.env.NO_GFREE ? '' : 'Google Flights did not answer the free search, and ') +
      'no paid source is ready: put a key in serpapi.key, scrapedo.key or hasdata.key next to server.js.', paid: false });
    if (!linkOk(o)) return out(429, LINK_BUSY);
    let last;
    for (const name of order) {
      const r = await PAID[name].ask(s);
      if (r.ok) return answer(r, name);
      if (NO_FLIGHTS.test(r.error || '')) return answer({ flights: [] }, name);   // nothing flies: the next source would say the same, for credits
      last = r;
    }
    return out(last.status, { error: last.error });
  });
}

/* every destination's cheapest flight from one airport, all airlines, live from Google Flights "Explore" (SerpApi): one search for the whole map.
   Exact dates (dep, ret) or a month of short trips (month 1–12, dur 1 = weekend, 2 = one week, 3 = two weeks). Prices are for one adult. */
const exploreCache = new Map();
const EXPLORE_RESERVE = 30;                                               // searches kept back each month for hotels and the "Live price" button
let usageCache = null, usageAsk = null;
/* a search counts when it is sent, so searches at once all see it and cannot all slip past a reserve; one that fails is given back */
function spend(){
  if (usageCache && usageCache.left != null) usageCache.left--;
  let done = false; return () => { if (!done && usageCache && usageCache.left != null) { done = true; usageCache.left++; } };
}
async function serpLeft(){                                                // searches left this month, asked at most every 5 minutes (once at a time)
  if (!(usageCache && Date.now() - usageCache.t < 5 * 60 * 1000))
    await (usageAsk || (usageAsk = (async () => { let left = null;
      try { const j = JSON.parse((await serpUsage()).body); if (j.ok && j.left != null) left = j.left; } catch (e) {}
      usageCache = { t: Date.now(), left }; })().finally(() => { usageAsk = null; })));
  return usageCache ? usageCache.left : null;
}
const leftNow = () => usageCache ? usageCache.left : null;              // read right before spend(): another search may have counted meanwhile
async function flightExplore(q, o){                                      // q: URLSearchParams with from, dep + ret? or month + dur, currency, cabin?, direct?
  const from = (q.get('from') || '').toUpperCase(), dep = q.get('dep') || '', ret = q.get('ret') || '';
  const month = +q.get('month') || 0, dur = +q.get('dur') || 0;
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v), isAp = v => /^[A-Z]{3}$/.test(v);
  const datesOk = dep ? isDate(dep) && (!ret || (isDate(ret) && ret >= dep)) : month >= 1 && month <= 12 && dur >= 1 && dur <= 3;
  if (!isAp(from) || !datesOk) return out(400, { error: 'from (airport code) and dep, or month (1–12) and dur (1–3), are required; ret must be after dep' });
  const key = serpKey();
  if (!key) return out(503, { error: 'No SerpApi key. Put it in serpapi.key next to server.js.' });
  const cur = (q.get('currency') || 'EUR').toUpperCase().slice(0, 3);
  const p = new URLSearchParams({ engine: 'google_travel_explore', departure_id: from, currency: cur, hl: 'en', gl: 'de', adults: '1' });
  if (dep) { p.set('type', ret ? '1' : '2'); p.set('outbound_date', dep); if (ret) p.set('return_date', ret); }
  else { p.set('month', String(month)); p.set('travel_duration', String(dur)); }
  const cabin = { premium_economy: '2', business: '3', first: '4' }[q.get('cabin')];
  if (cabin) p.set('travel_class', cabin);
  if (q.get('direct') === '1') p.set('stops', '1');
  const ck = p.toString(), hit = exploreCache.get(ck);
  if (hit && Date.now() - hit.t < 3600 * 1000) return out(200, hit.body);
  return once(ck, async () => {
  await serpLeft(); const left = leftNow();
  if (left != null && left < EXPLORE_RESERVE) return out(429, { error: `Only ${left} SerpApi searches left this month: they are kept for hotels and the Live price button.` });
  if (!linkOk(o)) return out(429, LINK_BUSY);
  p.set('api_key', key);
  const back = spend();
  try {
    const r = await fetch('https://serpapi.com/search.json?' + p, { signal: AbortSignal.timeout(30000) });
    const j = await r.json();
    if (!r.ok || j.error) { back(); return out(r.ok ? 502 : r.status, { error: j.error || ('SerpApi ' + r.status) }); }
    const seen = new Set();
    const deals = (j.destinations || []).map(d => ({
      dest: String((d.destination_airport || {}).code || ''), city: d.name || '', country: d.country || '',
      dep: d.start_date || '', ret: d.end_date || null, price: +d.flight_price || 0,
      airline: d.airline || '', code: /^[A-Z0-9]{2}$/.test(d.airline_code || '') ? d.airline_code : null,
      stops: +d.number_of_stops || 0, duration: d.flight_duration || null, link: d.link || null,
    })).filter(d => isAp(d.dest) && d.price > 0 && isDate(d.dep))
      .sort((a, b) => a.price - b.price).filter(d => !seen.has(d.dest) && seen.add(d.dest));   // one per airport: the cheapest
    const body = JSON.stringify({ ok: true, currency: cur, at: Date.now(), deals });
    remember(exploreCache, ck, { t: Date.now(), body });
    return out(200, body);
  } catch (e) { back(); return out(502, { error: 'SerpApi unreachable: ' + e.message }); }
  });
}

/* Book for a Google Hotels place: a redirect to its cheapest offer on a booking site, with the dates
   (SerpApi place details: one search, cached 1 hour). fb is the place's own Google Hotels page with the dates, made by the page:
   used when there is no key, few searches are left, or no offer has a link. */
const goCache = new Map();
const BOOK_RESERVE = 10;                                                  // searches kept back each month for the hotel lists
const GOOGLE_PLACE = /^https:\/\/www\.google\.com\/travel\/hotels\/entity\/[\w-]+(\/prices)?(\?[\w.~%=&-]*)?$/;
const go = location => ({ status: 302, body: '', location });
async function hotelGo(q, opt){                                          // q: URLSearchParams with token, q, ci, co, adults, currency, fb; opt.link: public link
  const token = q.get('token') || '', ci = q.get('ci') || '', co = q.get('co') || '';
  const fb = GOOGLE_PLACE.test(q.get('fb') || '') ? q.get('fb') : 'https://www.google.com/travel/hotels';
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const key = serpKey();
  if (!key || !/^[\w-]{8,300}$/.test(token) || !isDate(ci) || !isDate(co) || co <= ci) return go(fb);
  const p = new URLSearchParams({ engine: 'google_hotels', q: (q.get('q') || 'hotel').slice(0, 120), property_token: token,
    check_in_date: ci, check_out_date: co, adults: String(Math.min(9, +q.get('adults') || 2)), currency: /^[A-Z]{3}$/.test(q.get('currency') || '') ? q.get('currency') : 'EUR', gl: 'de', hl: 'en' });   // the page's currency, so the offer opens in it
  const ck = p.toString(), hit = goCache.get(ck);
  if (hit && Date.now() - hit.t < 3600 * 1000) return go(hit.url);
  return once('go:' + ck, async () => {
  await serpLeft(); const left = leftNow();
  if ((left != null && left < BOOK_RESERVE) || !linkOk(opt)) return go(fb);
  p.set('api_key', key);
  const back = spend();
  try {
    const r = await fetch('https://serpapi.com/search.json?' + p, { signal: AbortSignal.timeout(20000) });
    const j = await r.json();
    if (!r.ok || j.error) { back(); return go(fb); }
    const night = x => +((x.rate_per_night || {}).extracted_lowest) || 0;
    const best = list => (list || []).filter(x => x && /^https:\/\/[!-~]+$/.test(x.link || '') && night(x) > 0)       // a header-safe link only
      .sort((a, b) => night(a) - night(b))[0];
    const o = best(j.prices) || best(j.featured_prices);                  // featured ones are ads: only when no other site has a link
    const url = o ? o.link : fb;
    remember(goCache, ck, { t: Date.now(), url });
    return go(url);
  } catch (e) { back(); return go(fb); }
  });
}

/* how much of the monthly SerpApi quota is left (the account page itself is free) */
async function serpUsage(){
  const key = serpKey();
  if (!key) return out(503, { error: 'No SerpApi key.' });
  try {
    const r = await fetch('https://serpapi.com/account.json?api_key=' + encodeURIComponent(key), { signal: AbortSignal.timeout(10000) });
    const j = await r.json();
    if (!r.ok || j.error) return out(502, { error: j.error || ('SerpApi ' + r.status) });
    const left = j.total_searches_left != null ? j.total_searches_left : j.plan_searches_left;
    return out(200, { ok: true, used: j.this_month_usage, limit: j.searches_per_month, left });
  } catch (e) { return out(502, { error: 'SerpApi unreachable: ' + e.message }); }
}

/* address path -> file on disk, or null when it must not be served */
function resolveFile(pathname){
  let p;
  try { p = decodeURIComponent(pathname); } catch (e) { return null; }      // malformed, e.g. "/%"
  if (p.includes('\0')) return null;                                       // "/js/%00": fs throws on it and that stopped the server
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(ROOT, p));
  // only the site itself: the pages in the root, and the css, js, image, app-icon and data folders
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (!/^[\w-]+\.html$|^(css|js|background-image|icons|data)\/[^/]+$/i.test(rel)) return null;
  return file;
}
function serveFile(req, res, url){
  const file = resolveFile(url.pathname);
  if (!file) return send(res, 404, 'Not found', 'text/plain');
  try { fs.readFile(file, onRead); } catch (e) { return send(res, 404, 'Not found', 'text/plain'); }   // a bad path must never stop the server
  function onRead(err, data){
    if (err) return send(res, 404, 'Not found', 'text/plain');
    const cookie = /\.html$/i.test(file) && stats.cookieFor(req.headers);
    if (cookie) res.setHeader('Set-Cookie', cookie);
    if (url.pathname === '/js/common.js') stats.record(req.headers, process.env.VISITS_DIR);      // an opened page: count it
    send(res, 200, data, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
  }
}

const SITE = `http://localhost:${PORT}/index.html`;
function openBrowser(){
  if (process.env.NO_OPEN) return;
  const { exec } = require('child_process');
  const cmd = process.platform === 'win32' ? `start "" "${SITE}"` : process.platform === 'darwin' ? `open "${SITE}"` : `xdg-open "${SITE}"`;
  exec(cmd, () => {});
}

module.exports = { corsOrigin, tpGet, hotelSearch, hotelGo, hotelFree, hotelCountry, countryCities, cityGeo, flightLive, flightExplore, serpUsage, resolveFile, TYPES, LINK_PER_HOUR,
  gfTfs, gfParse, GF, PAID, PAID_FREE };
if (require.main !== module) return;                                      // required as a library: don't start the server

const reply = (res, p, req) => p.then(r => r.location ? (res.writeHead(r.status, { Location: r.location, 'Cache-Control': 'no-store' }), res.end())
  : send(res, r.status, r.body, null, corsOrigin(req.headers.origin)));
// through the public link (Tailscale Funnel adds x-forwarded-for; own Tailscale devices carry a login), as stats.js counts it
const viaLink = req => ({ link: !!(req.headers['x-forwarded-for'] && !req.headers['tailscale-user-login']) });
const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (e) { return send(res, 400, 'Bad request', 'text/plain'); }
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed', 'text/plain');
  if (url.pathname.startsWith('/tp/')) return reply(res, tpGet(url.pathname.slice(3), url.search), req);
  if (url.pathname === '/hotels/search') return reply(res, hotelSearch(url.searchParams, viaLink(req)), req);
  if (url.pathname === '/hotels/go') return reply(res, hotelGo(url.searchParams, viaLink(req)), req);
  if (url.pathname === '/hotels/free') return reply(res, hotelFree(url.searchParams), req);
  if (url.pathname === '/hotels/country') return reply(res, hotelCountry(url.searchParams), req);
  if (url.pathname === '/geo/city') return reply(res, cityGeo(url.searchParams), req);
  if (url.pathname === '/flights/live') return reply(res, flightLive(url.searchParams, viaLink(req)), req);
  if (url.pathname === '/flights/explore') return reply(res, flightExplore(url.searchParams, viaLink(req)), req);
  if (url.pathname === '/serpapi/usage') return reply(res, serpUsage(), req);
  serveFile(req, res, url);
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.log(`\n  ℹ️  Heybe is already running. Opening ${SITE}\n`);
    openBrowser();
    setTimeout(() => process.exit(0), 1500);
  } else { console.error(e); process.exit(1); }
});
server.listen(PORT, process.env.HOST || '127.0.0.1', () => {
  console.log(`\n  🌴 Heybe is running:  ${SITE}\n`);
  console.log('  ✈️  Ryanair prices are live; every other airline: "Live price · all airlines" (Google Flights, free'
    + (paidReady() ? '; SerpApi, Scrape.do or HasData when it fails)' : '; add serpapi.key, scrapedo.key or hasdata.key for when it fails)'));
  console.log('\n  Keep this window open while you use the site. Press Ctrl+C to stop.\n');
  openBrowser();   // open only once the server is ready
});
