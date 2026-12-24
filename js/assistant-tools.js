/* ============ Heybe — assistant tools ============
   Tool definitions + their implementation, used by
   the MCP server for other agents (mcp/holi-mcp.js).
   Needs airports.js, common.js and visa.js loaded first. */
const HEYBE_TOOLS=(()=>{
/* ---------------- tools Claude can use ---------------- */
const TOOLS=[
  { name:'search_airports',
    description:'Look up airports or countries by name in any language (e.g. "Nürnberg", "ispanya", "London"). Returns IATA codes, and country codes like "C:ES" meaning every airport in that country. Use this to turn place names into codes before searching fares.',
    input_schema:{type:'object',properties:{query:{type:'string',description:'City, airport, country or code'}},required:['query']} },
  { name:'find_deals',
    description:'Live fares (per person) from an origin to many destinations at once, inside flexible date windows: Ryanair, plus every other airline from Kiwi.com (one booking, at most 1 stop, no self-transfer). Returns the cheapest option per destination, sorted by price, with a booking link. Use for "where can I go", "cheapest places", "anywhere" or country-wide questions. Omit the return dates for one-way. With from "ANY" only Ryanair is searched.',
    input_schema:{type:'object',properties:{
      from:{type:'string',description:'Origin IATA code (e.g. "NUE"), a country as "C:DE" for all its airports, or "ANY" for every city with a direct flight to `to` (then `to` must be an airport or country)'},
      to:{type:'string',description:'"ANY" for everywhere (default), a destination IATA code, or a country as "C:ES"'},
      depart_from:{type:'string',description:'Earliest departure date YYYY-MM-DD'},
      depart_to:{type:'string',description:'Latest departure date YYYY-MM-DD'},
      return_from:{type:'string',description:'Earliest return date YYYY-MM-DD (omit for one-way)'},
      return_to:{type:'string',description:'Latest return date YYYY-MM-DD'},
      min_nights:{type:'integer'}, max_nights:{type:'integer'},
      include_nearby:{type:'boolean',description:'Also search larger airports within 250 km of the origin'},
      max_results:{type:'integer',description:'Default 25'}},
      required:['from','depart_from','depart_to']} },
  { name:'route_calendar',
    description:'Cheapest one-way price for every day of the given months on one route, in both directions, with its airline: Ryanair and every other airline from Kiwi.com (live). Use it to find the cheapest exact dates once a destination is chosen.',
    input_schema:{type:'object',properties:{
      from:{type:'string',description:'Origin IATA'}, to:{type:'string',description:'Destination IATA'},
      months:{type:'array',items:{type:'string'},description:'Months as YYYY-MM, e.g. ["2026-12"]'}},
      required:['from','to','months']} },
  { name:'find_multi_city',
    description:'Live Ryanair multi-city round trips that always end back home: HOME → city A (stay) → city B (stay) → HOME, or with last_stop set, HOME → ? [→ ?] → LAST_STOP (stay) → HOME. Every leg is a direct flight; the in-between cities are found automatically, or limited with must_visit. Use when the user wants to combine cities, hop between places, do a tour, or names the place they want to finish their trip in.',
    input_schema:{type:'object',properties:{
      home:{type:'string',description:'Start airport IATA code, e.g. "NUE".'},
      last_stop:{type:'string',description:'Optional fixed LAST city before flying home: airport code (e.g. "PMI") or country "C:ES". Then the route is HOME → ? [→ ?] → LAST_STOP → HOME and `stops` counts the cities found before it.'},
      stops:{type:'integer',description:'Cities found automatically: 1 or 2 (default 2)'},
      depart_from:{type:'string',description:'Earliest departure from home, YYYY-MM-DD'},
      depart_to:{type:'string',description:'Latest departure from home, YYYY-MM-DD'},
      home_by:{type:'string',description:'Latest date to be back home, YYYY-MM-DD'},
      min_nights:{type:'integer',description:'Minimum nights in each city (default 3)'},
      max_nights:{type:'integer',description:'Maximum nights in each city (default 5)'},
      must_visit:{type:'string',description:'Optional airport code or country code like "C:ES" that one of the two stops must be in'},
      max_results:{type:'integer',description:'Default 15'}},
      required:['home','depart_from','depart_to','home_by']} },
  { name:'get_my_trip',
    description:"The user's current plan saved in this site: origin, destination, preferred dates, flexibility, travellers, currency, plus fares and hotels they saved. Check it when the user says 'my trip', 'my dates' or asks for a recommendation without details.",
    input_schema:{type:'object',properties:{}} },
  { name:'make_links',
    description:'Ready-to-click booking/search links for specific flights. Call this for every option you recommend and include the links in your answer.',
    input_schema:{type:'object',properties:{options:{type:'array',items:{type:'object',properties:{
      from:{type:'string'}, to:{type:'string'}, depart:{type:'string',description:'YYYY-MM-DD'}, return:{type:'string',description:'YYYY-MM-DD, omit for one-way'}},
      required:['from','to','depart']}}},required:['options']} },
];

const today=()=>{ const d=new Date(); d.setHours(0,0,0,0); return d; };
const clampDate=s=>{ const d=H.parse(s); return (!d||isNaN(d))?H.fmt(today()):(d<today()?H.fmt(today()):s); };

async function runTool(name,input){
  const T=H.trip();
  if(name==='search_airports'){
    return AP.search(String(input.query||''),8).map(a=>a.isCountry?{code:a.code,country:a.country,airports:a.count}:{code:a.code,city:a.city,airport:a.name,country:a.country});
  }
  if(name==='get_my_trip'){
    const fares=Object.values(H.load('fares',{})).sort((a,b)=>a.price-b.price).slice(0,10);
    return {today:H.fmt(today()),trip:{from:T.from,to:T.to,from_name:H.cityOf(T.from),to_name:H.cityOf(T.to),preferred_departure:T.start,
      preferred_return:T.tripType==='rt'?T.end:null,flex_days:T.flex,
      passport:'Turkish',visa_filter_allowed_categories:VISA.selected().map(k=>VISA.CATS.find(c=>c.k===k).label),has_schengen_visa:true,adults:T.adults,children:T.children,currency:T.currency,min_nights:T.minNights||null},
      saved_fares:fares, saved_hotels:H.list('shortlist').slice(0,10)};
  }
  if(name==='make_links'){
    return (input.options||[]).map(o=>{ const q={from:o.from,to:o.to,dep:o.depart,ret:o.return||null,adults:T.adults,children:T.children,cabin:T.cabin};
      return {...o,ryanair:RYANAIR.bookUrl(q),google_flights:FLIGHT_SITES[0].url(q),skyscanner:FLIGHT_SITES[1].url(q)}; });
  }
  if(name==='find_multi_city'){
    const r=await (input.last_stop?MULTI.viaLoop:MULTI.search)({from:String(input.home).toUpperCase(),last:input.last_stop?String(input.last_stop).toUpperCase():null,stops:input.stops===1?1:2,outFrom:clampDate(input.depart_from),outTo:clampDate(input.depart_to||input.depart_from),
      latest:clampDate(input.home_by),minN:input.min_nights||3,maxN:input.max_nights||5,currency:T.currency,must:input.must_visit?String(input.must_visit).toUpperCase():null});
    return {airline:'Ryanair only (live prices); other airlines are not searched here, give make_links for them. Prices per person for all flights of the route',travellers:(T.adults||1)+(T.children||0),found:r.itineraries.length,
      routes:r.itineraries.slice(0,input.max_results||15).map(it=>({total_per_person:+it.total.toFixed(2),currency:it.cur,stops:it.stops,nights:it.nights,
        visa_per_stop:it.legs.slice(0,-1).map(l=>`${l.to}: ${VISA.info(l.to).label}`),
        legs:it.legs.map(l=>({from:l.from,to:l.to,depart:l.dep.replace('T',' ').slice(0,16),price:l.price,
          airline:AIRLINES[l.airline]||l.airline||'Ryanair',
          book:l.src==='tp'?(l.link||FLIGHT_SITES[0].url({from:l.from,to:l.to,dep:l.dep.slice(0,10),ret:null,adults:T.adults,children:T.children,cabin:T.cabin}))
            :RYANAIR.bookUrl({from:l.from,to:l.to,dep:l.dep.slice(0,10),ret:null,adults:T.adults,children:T.children})}))})),
      ...(!r.itineraries.length?{note:'No combinations fit. Suggest more flexible dates, a later home_by, or fewer nights per city.'}:{})};
  }
  if(name==='route_calendar'){
    const months=(input.months||[]).slice(0,3).map(m=>m.slice(0,7)+'-01');
    const m=months[months.length-1]||'', kw=months.length?{kiwi:[months[0],H.fmt(new Date(+m.slice(0,4),+m.slice(5,7),0))]}:{};   // Kiwi: first to last day
    const [out,back]=await Promise.all([FARES.perDay(input.from,input.to,months,T.currency,false,undefined,kw),FARES.perDay(input.to,input.from,months,T.currency,false,undefined,kw)]);
    const flat=o=>Object.fromEntries(Object.entries(o).sort().map(([d,v])=>[d,{price:v.price,airline:AIRLINES[v.airline]||v.airline||'Ryanair',stops:v.stops||0}]));
    const res={currency:(Object.values(out)[0]||Object.values(back)[0]||{}).cur||T.currency,outbound:flat(out),inbound:flat(back)};
    if(out[NET.FAILED]||back[NET.FAILED]) res.error='Could not reach Ryanair for some of these months. Try again in a minute.';   // not "no flights"
    else if(!Object.keys(res.outbound).length&&!Object.keys(res.inbound).length) res.note='No flights found on this route in these months (Ryanair and Kiwi.com).';
    return res;
  }
  if(name==='find_deals'){
    const from=String(input.from||'').toUpperCase(), to=String(input.to||'ANY').toUpperCase();
    const fromCountry=H.isCountry(from), fromAny=from==='ANY';
    if(fromAny&&to==='ANY') throw new Error('from and to cannot both be ANY');
    const origins=fromAny?await RYANAIR.sourcesTo(to,clampDate(input.depart_from),clampDate(input.return_to||input.depart_to||input.depart_from),T.currency):fromCountry?AP.inCountry(from.slice(2),25).map(a=>a.code):[from,...(input.include_nearby?AP.near(from,250,5).map(a=>a.code):[])];
    const toAirport=(to!=='ANY'&&!H.isCountry(to))?to:null, toCC=H.isCountry(to)?to.slice(2):null;
    if(toAirport) origins.splice(0,origins.length,...origins.filter(c=>c!==toAirport));   // Spain → Palma: Palma is not a departure
    const rt=!!input.return_from;
    const p={outFrom:clampDate(input.depart_from),outTo:clampDate(input.depart_to||input.depart_from)};
    if(rt){ p.inFrom=clampDate(input.return_from); p.inTo=clampDate(input.return_to||input.return_from); }
    const queue=[...origins], got=[]; let failed=0;
    await Promise.all(Array.from({length:6},async()=>{ while(queue.length){ const o=queue.shift();
      try{ got.push(...await (rt?RYANAIR.roundTrips({from:o,to:toAirport,...p,minN:input.min_nights||1,maxN:input.max_nights||60,currency:T.currency})
                                :RYANAIR.oneWays({from:o,to:toAirport,outFrom:p.outFrom,outTo:p.outTo,currency:T.currency}))); }
      catch(e){ failed++; } } }));
    // every other airline, live, from Kiwi.com (free); asked in the currency Ryanair answered in, so the prices compare
    if(!fromAny){
      const cur=(got[0]&&got[0].cur)||T.currency;
      const kw=await KIWI.anywhere({from:fromCountry?[from]:origins,to:toAirport||(toCC?to:null),...p,...(rt?{minN:input.min_nights||1,maxN:input.max_nights||60}:{}),currency:cur}).catch(()=>[]);
      const ryFrom=new Set(got.map(d=>d.origin));
      got.push(...kw.filter(d=>!(ryFrom.has(d.origin)&&(d.carriers||[]).every(c=>H.RY.includes(c)))));   // Ryanair answered: its own live price
    }
    // all other airlines (cached Aviasales prices) when the local server is running
    if(await TP.available()){
      const qs=fromAny?(toAirport?[{from:null,to:toAirport}]:AP.inCountry(toCC,8).map(a=>({from:null,to:a.code}))):origins.slice(0,10).map(o=>({from:o,to:toAirport}));
      await pool(qs,4,async q=>{ got.push(...await (rt?TP.roundTrips({...q,...p,minN:input.min_nights||1,maxN:input.max_nights||60,currency:T.currency})
        :TP.oneWays({...q,outFrom:p.outFrom,outTo:p.outTo,currency:T.currency}))); });
    }
    const best=new Map();
    got.forEach(d=>{ const a=AP.byCode(d.dest); d.cc=a?a.cc:''; if(toCC&&d.cc!==toCC) return; if(!fromAny&&!toAirport&&origins.includes(d.dest)) return;
      const k=(fromCountry||fromAny)?d.origin+'>'+d.dest:d.dest, c=best.get(k); if(!c||d.pp<c.pp) best.set(k,d); });
    const deals=[...best.values()].sort((a,b)=>a.pp-b.pp).slice(0,input.max_results||25).map(d=>({
      from:d.origin,to:d.dest,city:d.destCity,country:d.country,
      depart:d.outDep.replace('T',' ').slice(0,16),return:d.inDep?d.inDep.replace('T',' ').slice(0,16):null,
      nights:d.inDep?H.diff(H.parse(d.outDep.slice(0,10)),H.parse(d.inDep.slice(0,10))):null,price_per_person:d.pp,currency:d.cur,airline:[...new Set([H.alOf(d),d.inAirline].filter(Boolean))].map(c=>AIRLINES[c]||c).join(' + '),   // a mixed trip: both airlines
      stops:Math.max(d.stops||0,d.rstops||0),
      price_type:d.src==='tp'?'cached price (may be sold out)':d.src==='kiwi'?'live Kiwi.com price (one booking)':'live Ryanair price',
      book:d.src==='tp'?d.link:d.src==='kiwi'?KIWI.book(d,T.adults||1,T.children||0):null,
      visa_turkish_passport:VISA.info(fromAny?d.origin:d.dest).label}));
    return {airline:fromAny?'Ryanair only (live prices) when the origin is ANY; give make_links for other airlines':'Ryanair live, plus every other airline live from Kiwi.com',origins_checked:origins,travellers:(T.adults||1)+(T.children||0),found:best.size,
      deals,...(origins.length&&failed===origins.length?{error:'Could not reach Ryanair'}:{}),...(!deals.length?{note:'No flights match. Try other dates, include_nearby, or a different origin.'}:{})};
  }
  throw new Error('Unknown tool '+name);
}

return {TOOLS,run:runTool,today};
})();
