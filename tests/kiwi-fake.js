/* A fake Kiwi.com GraphQL for the tests: build itineraries with seg/leg/trip, answer with kiwiFetch(handler, other). */
const ok = data => ({ ok: true, status: 200, json: async () => data });
const NAMES = { FR: 'Ryanair', W6: 'Wizz Air', PC: 'Pegasus', U2: 'easyJet', VY: 'Vueling', LH: 'Lufthansa' };
const seg = (c, from, to, dep, layover = null) => ({ segment: { code: '100', carrier: { code: c, name: NAMES[c] }, source: { localTime: dep, station: { code: from } },
  destination: { localTime: dep.slice(0, 11) + '23:00:00', station: { code: to } } }, layover });
const leg = (...s) => ({ sectorSegments: s });
const trip = (price, out, back, { vi = false, url = '/en/booking/?direct=true&passengers=1-0-0&token=T' + price } = {}) =>
  ({ price: { amount: String(price) }, travelHack: { isVirtualInterlining: vi }, bookingOptions: { edges: [{ node: { bookingUrl: url } }] }, ...(back ? { outbound: out, inbound: back } : { sector: out }) });
const RECHECK = { isBaggageRecheck: true, isStationChange: false }, CHANGE = { isBaggageRecheck: false, isStationChange: true }, PLAIN = { isBaggageRecheck: false, isStationChange: false };

/* a fake fetch for Kiwi: handler(featureName, variables) → the field's value (or a Response) */
function kiwiFetch(handler, other = () => null){
  const f = async (url, o = {}) => { url = String(url); f.urls.push(url);
    if (url.startsWith('https://api.skypicker.com/')) {
      const name = new URL(url).searchParams.get('featureName'), body = JSON.parse(o.body); f.kiwi.push({ name, v: body.variables, q: body.query, referrer: o.referrerPolicy });
      const r = await handler(name, body.variables); if (r && r.json) return r;
      const field = (body.query.match(/\{(\w+)\(search/) || [])[1];
      return ok({ data: { [field]: r } }); }
    const m = other(url); if (m) return m;
    return { ok: false, status: 500, json: async () => ({}) }; };
  f.urls = []; f.kiwi = []; return f;
}
const its = list => ({ __typename: 'Itineraries', itineraries: list });
/* the city list (one-per-city): price, departure and arrival of the cheapest trip to each city, no airline */
const city = (from, to, dep, arr, price) => ({ price: { amount: String(price) }, source: { localTime: dep, station: { code: from } }, destination: { localTime: arr, station: { code: to } } });
const cities = list => ({ __typename: 'OnePerCityItineraries', itineraries: list });

module.exports = { ok, NAMES, seg, leg, trip, RECHECK, CHANGE, PLAIN, kiwiFetch, its, city, cities };
