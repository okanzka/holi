/* A fake Ryanair fare finder for the multi-city tests, answering in Ryanair's own shapes.
   rows: every flight out of a city, { FROM: [row(...)] } (the /oneWayFares search);
   days: the cheapest fare per day of one pair, { 'A>B': { '09' or '2027-01-09': price } } (/cheapestPerDay); asked collects the pairs looked up. */
const ok = data => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
const row = (o, d, day, price) => ({ origin: o, destination: d, day: String(day).length <= 2 ? `2027-01-${day}` : day, price });   // day: '09' (Jan 2027) or a date
const CITY = { NUE: 'Nuremberg', IST: 'Istanbul', FCO: 'Rome', BCN: 'Barcelona', PMI: 'Palma de Mallorca', MLA: 'Malta', VIE: 'Vienna', LIS: 'Lisbon', ATH: 'Athens', VLC: 'Valencia', STN: 'London' };
const dayOf = d => String(d).length <= 2 ? `2027-01-${String(d).padStart(2, '0')}` : d;

function ryanairFetch(rows = {}, days = {}, asked = []){
  const f = url => { f.urls.push(String(url)); const u = new URL(url), q = u.searchParams;
    const pd = u.pathname.match(/\/oneWayFares\/(\w+)\/(\w+)\/cheapestPerDay$/);
    if (pd) { const k = pd[1] + '>' + pd[2]; asked.push(k);
      return ok({ outbound: { fares: Object.entries(days[k] || {}).map(([d, p]) => ({ day: dayOf(d), price: { value: p, currencyCode: 'EUR' },
        departureDate: dayOf(d) + 'T08:00:00', arrivalDate: dayOf(d) + 'T10:00:00' })) } }); }
    if (u.pathname.endsWith('/oneWayFares')) return ok({ fares: (rows[q.get('departureAirportIataCode')] || []).map(r => ({ outbound: {
      arrivalAirport: { iataCode: r.destination, city: { name: CITY[r.destination] || r.destination }, countryName: '' },
      departureDate: r.day + 'T10:00:00', arrivalDate: r.day + 'T12:00:00', price: { value: r.price, currencyCode: 'EUR' }, flightNumber: 'FR1' } })) });
    return ok({}); };
  f.urls = []; return f;
}
module.exports = { ryanairFetch, row };
