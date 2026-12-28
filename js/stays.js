/* ============ Heybe — stay planner ============
   Pick a flight option → one stay per city of that trip (12 suggestions each, more on request),
   choose one per city, then see the total accommodation (and trip) cost.
   Suggestions with prices come from Google Hotels via SerpApi through server.js
   (key in serpapi.key). Without it, every city still gets ready-made search links
   and a box to enter the place and price you picked.                              */
const STAYS = {
  KEY:'stayPlan',
  plan(){ const p=H.load(this.KEY,null); return p&&Array.isArray(p.cities)&&p.cities.length?(Array.isArray(p.picks)||(p.picks=[]),p):null; },
  save(p){ H.save(this.KEY,p); },
  clear(){ try{ localStorage.removeItem('heybe.'+this.KEY); }catch(e){} },

  /* every flight except the last one lands in a city where you sleep */
  fromLegs(legs){
    const out=[];
    for(let i=0;i<legs.length-1;i++){
      const l=legs[i], n=legs[i+1], ci=String(l.arr||l.dep).slice(0,10), co=String(n.dep).slice(0,10);
      if(co<=ci) continue;
      const a=AP.byCode(l.to);
      out.push({code:l.to,city:a?(a.city||a.name):(l.city||l.to),cc:a?a.cc:'',ci,co,nights:H.diff(H.parse(ci),H.parse(co))});
    }
    return out;
  },
  city(code,ci,co,name){ const a=AP.byCode(code); return {code,city:a?(a.city||a.name):(name||code),cc:a?a.cc:'',ci,co,nights:H.diff(H.parse(ci),H.parse(co))}; },

  /* the plan for a calendar: its flights (at their own times when the plan has them: time/arr, rtime/rarr for the way back) and its stays */
  cal(P){
    const at=(t,d)=>t&&String(t).slice(0,10)===String(d).slice(0,10)?t:d;
    return CAL.make((P.flights||[]).flatMap(f=>[{from:f.from,to:f.to,dep:at(f.time,f.dep),arr:f.time?f.arr:null,url:f.url},
        f.ret&&{from:f.to,to:f.from,dep:at(f.rtime,f.ret),arr:f.rtime?f.rarr:null,url:f.url}]),
      P.cities.map((c,i)=>{ const p=P.picks[i], booked=p&&(p.total||p.link);   // "No booking needed": the city only
        return {code:c.code,city:c.city,name:booked?p.name:null,ci:c.ci,co:c.co,url:booked&&/^https?:\/\//i.test(p.link||'')?p.link:null}; }));
  },
  /* everything the trip needs booking: each flight, then each chosen stay (plain text; escape when drawing) */
  bookItems(P){
    const ok=u=>/^https?:\/\//i.test(u||''), out=[];
    (P.flights||[]).forEach((f,i)=>{ if(ok(f.url)) out.push({key:'f'+i,kind:'flight',title:`${f.from} → ${f.to}${f.ret?' · return':''}`,
      sub:H.short(H.parse(f.dep))+(f.ret?' → '+H.short(H.parse(f.ret)):''),url:f.url}); });
    P.cities.forEach((c,i)=>{ const p=P.picks[i]; if(!p||(!p.total&&!p.link)) return;
      const url=ok(p.link)?p.link:`https://www.booking.com/searchresults.html?ss=${encodeURIComponent(p.name+' '+c.city)}&checkin=${c.ci}&checkout=${c.co}&group_adults=${P.adults||1}&group_children=${P.children||0}&no_rooms=1`;
      out.push({key:'s'+i,kind:'stay',cc:c.cc,title:p.name,sub:`${c.city} · ${H.short(H.parse(c.ci))} → ${H.short(H.parse(c.co))}`,url}); });
    return out;
  },

  /* save the plan and open the hotels page; `flights` = [{from,to,dep,ret?,url,time?,arr?,rtime?,rarr?}] to book with the stays
     (time/arr: the flight's local times, for the calendar). `party` {adults,children}: who sleeps there, when not the trip's travellers (Meet up) */
  start({cities,flightPP,cur,label,flights,party}){
    cities=(cities||[]).filter(c=>c&&c.nights>0);
    if(!cities.length){ H.toast('No nights to book on this trip'); return; }
    const t=H.trip(), old=this.plan(), who=party||{adults:t.adults||1,children:t.children||0};
    // 🏨 on the same trip again (back from Flights): the stays chosen and the "Booked" marks stay
    const same=!!old&&old.cities.length===cities.length&&old.cities.every((c,i)=>c.code===cities[i].code&&c.ci===cities[i].ci&&c.co===cities[i].co);
    // one city: the Hotels search above the planner gets the same place and nights
    if(cities.length===1) H.setTrip({city:cities[0].city,chosen:{ci:cities[0].ci,co:cities[0].co}});
    this.save({cities,flightPP:flightPP||null,cur:cur||t.currency,label:label||cities.map(c=>c.city).join(' → '),flights:flights||[],booked:same&&old.booked||{},
      adults:who.adults||1,children:who.children||0,picks:same?old.picks:[],step:same&&old.step||0,kind:same&&old.kind||'both',created:Date.now()});
    location.href='hotels.html#stays';
  },

  _svc:null,
  async available(){
    if(this._svc!==null) return this._svc;
    // two sources: Google Hotels (needs the SerpApi key) and the free one (Wikidata + Xotelo, no key)
    try{ const d=(await NET.json('/tp/health',{},5000)).data||{}; this._svc=(d.hotels||d.freeHotels)?{serp:!!d.hotels,free:!!d.freeHotels}:false; }catch(e){ this._svc=false; }
    return this._svc;
  },
  /* -> the places, with list.at: when their prices were asked (the server's time, so a server copy does not look newer than it is).
     Kept for an hour from then, like flight prices: 6 h on the server + 6 h here once showed 12-hour-old prices as live. */
  /* a map box is hidden for a new search: a map still loading for the old one must not show up */
  mapGone(box){ if(box) box._run=(box._run||0)+1; },
  _run:{},   // searches on their way: Hotels and the stay planner ask the same at once, one SerpApi search must do
  async search(c,adults,cur){
    const ck='stays2:'+[c.city,c.ci,c.co,adults,cur].join('|'), hit=H.load(ck,null);
    if(hit&&Date.now()-hit.t<3600e3) return Object.assign(hit.list,{at:hit.t});
    const run=this._run[ck]||(this._run[ck]=this._search(c,adults,cur,ck).finally(()=>{ delete this._run[ck]; }));
    const list=await run;
    return Object.assign(JSON.parse(JSON.stringify(list)),{at:list.at});   // each caller its own copy (the planner adds to the places)
  },
  async _search(c,adults,cur,ck){
    const svc=(await this.available())||{}, ats=[];
    const ask=(path,q)=>NET.json(path+'?'+new URLSearchParams({q,ci:c.ci,co:c.co,adults,currency:cur}),{},60000)
      .then(r=>{ const j=r.data||{}; if(!r.ok||!j.ok) throw new Error(j.error||'Hotel search failed'); ats.push(+j.at||Date.now()); return j.properties||[]; });
    const res=await Promise.allSettled([svc.serp?ask('/hotels/search',`hostels and hotels in ${c.city}`):Promise.reject(new Error('Hotel search is not set up')),
      svc.free?ask('/hotels/free',c.city):Promise.reject(new Error('Hotel search is not set up'))]);
    const ok=res.filter(r=>r.status==='fulfilled');
    if(!ok.length) throw res[0].reason;                                 // one source failing is fine, both is an error
    const list=this.merge(...ok.map(r=>r.value));
    if(svc.serp&&document.body) QUOTA.refresh();   // one Google Hotels search came off the month
    const at=Math.min(...ats);                                          // the older of the two sources
    if(ok.length===res.length||list.length) H.save(ck,{t:at,list});
    return Object.assign(list,{at});
  },
  /* one list from several sources: the same place is kept once, with the cheaper source's price — and that source's site and way to book,
     never another's (a Google €70 once showed as "cheapest on Booking.com", where it cost €85) — and whatever details either source has */
  merge(...lists){
    const m=new Map(), key=p=>AP.norm(p.name).replace(/[^\p{L}\p{N}]/gu,'')||String(p.name||'').toLowerCase().trim(), PRICE=['night','total','source','prices','token'];   // letters of every script count: "Hotel Αθήνα" is not "Hotel Πλάκα"
    const cheaper=(a,b)=>a.total&&b.total?a.total<b.total:(a.night||Infinity)<(b.night||Infinity);   // the whole stay when both have it
    lists.flat().forEach(p=>{ const k=key(p), o=m.get(k);
      if(!o){ m.set(k,{...p}); return; }
      const [win,lose]=cheaper(p,o)?[p,o]:[o,p], out={...win};
      for(const f in lose) if(!PRICE.includes(f)&&(out[f]==null||out[f]==='')) out[f]=lose[f];
      m.set(k,out); });
    return [...m.values()];
  },
  isHostel(p){ return /hostel|backpack|dorm|bunk|auberge|albergue|ostello|jugendherberge|youth/i.test((p.name||'')+' '+(p.description||'')+' '+(p.type||'')); },
  /* [lat,lon] of a place, or null (both hotel sources send gps:{latitude,longitude}) */
  ll(p){ const g=p&&p.gps; if(!g) return null;
    const a=parseFloat(g.latitude??g.lat), b=parseFloat(g.longitude??g.lng??g.lon);
    return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180&&(a||b)?[a,b]:null; },
  /* great-circle distance in km */
  km(a,b){ const r=Math.PI/180, s1=Math.sin((b[0]-a[0])*r/2), s2=Math.sin((b[1]-a[1])*r/2);
    return 12742*Math.asin(Math.sqrt(s1*s1+Math.cos(a[0]*r)*Math.cos(b[0]*r)*s2*s2)); },
  /* the middle of the places (median, so one far-away place does not pull it), when the city centre is unknown */
  mid(list){ const pts=list.map(p=>this.ll(p)).filter(Boolean); if(!pts.length) return null;
    const med=a=>{ a=a.slice().sort((x,y)=>x-y); const m=a.length>>1, v=a.length%2?a[m]:(a[m-1]+a[m])/2; return Math.round(v*1e6)/1e6; };
    return [med(pts.map(p=>p[0])),med(pts.map(p=>p[1]))]; },
  /* the city centre from the local server (OpenStreetMap), remembered per city; null when unknown */
  async centre(q){
    const k='geo:'+q.toLowerCase(), hit=H.load(k,null);
    if(hit) return hit.lat!=null?[hit.lat,hit.lon]:null;
    try{ const r=await NET.json('/geo/city?'+new URLSearchParams({q}),{},12000), d=r.data||{};
      if(!r.ok||!d.ok) return null; H.save(k,{lat:d.lat,lon:d.lon}); return d.lat!=null?[d.lat,d.lon]:null; }catch(e){ return null; }
  },
  /* MapLibre GL (sharp vector map, smooth zoom), loaded only when a map is shown */
  _ml:null,
  maplibre(){
    if(window.maplibregl) return Promise.resolve(window.maplibregl);
    if(this._ml) return this._ml;
    const base='https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/5.24.1/';
    const css=document.createElement('link');
    Object.assign(css,{rel:'stylesheet',href:base+'maplibre-gl.min.css',integrity:'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK',crossOrigin:'anonymous'});
    document.head.appendChild(css);
    return this._ml=new Promise((ok,no)=>{ const s=document.createElement('script');
      Object.assign(s,{src:base+'maplibre-gl.js',integrity:'sha384-nXMl9YiLoSG5KBPTFgvxVuIqQQcqIvo0bFrvoEaGJC6r7IibIzF1S36Zbf/sKBtL',crossOrigin:'anonymous'});
      s.onload=()=>ok(window.maplibregl); s.onerror=()=>{ this._ml=null; s.remove(); no(new Error('The map could not load')); };
      document.head.appendChild(s); });
  },
  /* OpenFreeMap vector styles: free, no key; dark one follows the app theme */
  mapStyle(){ return 'https://tiles.openfreemap.org/styles/'+(document.documentElement.dataset.theme==='dark'?'dark':'positron'); },
  /* up to `max` suggestions: cheapest well-rated ones, mixing hostels and hotels when "both" */
  pick(props,kind,nights,max=12){
    const half=Math.ceil(max/2);
    const all=(props||[]).filter(p=>p.rating==null||p.rating>=3.5).map(p=>({...p,hostel:STAYS.isHostel(p),tot:p.total||(p.night?p.night*nights:null)}))
      .filter(p=>kind==='hostel'?p.hostel:kind==='hotel'?!p.hostel:true);
    const priced=all.filter(p=>p.tot), unpriced=all.filter(p=>!p.tot).sort((a,b)=>(b.rating||0)-(a.rating||0));
    const hs=priced.filter(p=>p.hostel).sort((a,b)=>a.tot-b.tot), ht=priced.filter(p=>!p.hostel).sort((a,b)=>a.tot-b.tot);
    let list=kind==='both'?[...hs.slice(0,half),...ht].slice(0,max):[...hs,...ht].slice(0,max);
    if(kind==='both'&&list.length<max) list=[...list,...hs.slice(half)].slice(0,max);
    list.sort((a,b)=>a.tot-b.tot);
    // some places have no rate on the given dates: fill up with the best-rated of those
    if(list.length<max){
      const h2=unpriced.filter(p=>p.hostel), o2=unpriced.filter(p=>!p.hostel);
      const extra=kind==='both'?[...h2.slice(0,2),...o2,...h2.slice(2)]:unpriced;
      list=[...list,...extra.slice(0,max-list.length).map(p=>({...p,noPrice:true}))];
    }
    return list;
  },
  /* -> {site,url,label,keep?}: where to book this place at the price shown, with the dates filled in:
     its own Booking.com page when the price is Booking.com's (or nothing better is known);
     else, for a Google place (token), the server's /hotels/go: straight to its cheapest offer, the price shown
     (keep: its Google Hotels page, the link to save, which works without this server);
     else the site that gave the price, searched for the place by name (not sorted by price: cheaper other places came first);
     else (no source, or a site with no search link here) a Google Hotels search for the place.
     A guess on Booking.com could find nothing, or another place with a similar name. */
  book(p,o){
    const place=[p.name,o.city].filter(Boolean).join(', '), token=/^[\w-]{8,300}$/.test(p.token||'');
    const src=String(p.source||'').toLowerCase().replace(/\.com$|\s.*$/,'');
    if(/^https:\/\/(www\.)?booking\.com\/hotel\//i.test(String(p.link||''))&&(src==='booking'||!token))
      return {site:'Booking.com',label:'Book on Booking.com',url:String(p.link).split(/[?#]/)[0]+'?'+new URLSearchParams({checkin:o.ci,checkout:o.co,
        group_adults:o.adults||1,group_children:o.children||0,no_rooms:o.rooms||1})};
    if(token){ const keep=this.gHotel(p.token,o);
      return {site:'the cheapest site',label:'Book',keep,
        url:NET.SERVER+'/hotels/go?'+new URLSearchParams({token:p.token,q:place,ci:o.ci,co:o.co,adults:o.adults||1,currency:o.cur||H.trip().currency||'EUR',fb:keep})}; }
    const s=HOTEL_SITES.find(x=>src&&x.name.toLowerCase().replace(/\.com$|\s.*$/,'')===src&&x.name!=='Google Hotels');
    if(s) return {site:s.name,label:'Book on '+s.name,url:s.url({...o,city:place,stars:'',named:true})};
    return {site:'Google Hotels',label:'Compare on Google Hotels',
      url:'https://www.google.com/travel/search?q='+encodeURIComponent(`${place} ${o.ci} to ${o.co} ${o.adults||1} adults`)};
  },
  /* the place's own page on Google Hotels, with every site's offer, for these dates and adults.
     Google reads them from "ts", a small protobuf (guests: field 2, dates and nights: field 3); one it cannot read shows its own dates. */
  gHotel(token,o){
    const v=n=>{ const b=[]; do{ let x=n&127; n=Math.floor(n/128); if(n) x|=128; b.push(x); }while(n); return b; };
    const num=(f,n)=>[f<<3,...v(n)], msg=(f,b)=>[f<<3|2,...v(b.length),...b], day=s=>s.split('-').flatMap((x,i)=>num(i+1,+x));
    const n=Math.max(1,Math.round((Date.parse(o.co)-Date.parse(o.ci))/864e5));
    const guests=[...Array.from({length:Math.max(1,+o.adults||1)},()=>msg(1,num(1,3))).flat(),...num(2,0)];
    const b=[...num(1,1),...msg(2,guests),...msg(3,msg(2,[...msg(2,[...msg(1,day(o.ci)),...msg(2,day(o.co))]),...num(3,n)]))];
    const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; let ts='';   // base64url, no padding
    for(let i=0;i<b.length;i+=3){ const w=b[i]<<16|(b[i+1]||0)<<8|(b[i+2]||0);
      ts+=A[w>>18&63]+A[w>>12&63]+(i+1<b.length?A[w>>6&63]:'')+(i+2<b.length?A[w&63]:''); }
    return `https://www.google.com/travel/hotels/entity/${token}/prices?ts=${ts}`;
  },
  /* hotels page: every kind of place, cheapest first; a max per night drops the priced places above it */
  live(props,nights,budget){
    const max=+budget||0;
    return this.pick(props,'both',nights,24).filter(p=>!max||p.noPrice||p.tot/nights<=max);   // the price per night shown
  },
  /* a photo in the size it is shown (h -1: any height): TripAdvisor sends a 1 MB original unless asked for less;
     Google sizes its card photos, but its big ones come as =s10000 (up to 2.6 MB), so the window asks for its own width */
  photo(u,w=400,h=300){ if(!u) return ''; u=String(u);
    if(/^https:\/\/dynamic-media-cdn\.tripadvisor\.com\//.test(u)) return u.split('?')[0]+`?w=${w}&h=${h}&s=1`;
    if(h===-1&&/^https:\/\/lh\d\.googleusercontent\.com\/[^?#]+$/.test(u)) return u.replace(/=[\w-]*$/,'')+'=s'+w;
    return u; },
  /* what the place window shows; old saved results (one photo, no details) work too */
  details(p){
    const big=[...(p.photos&&p.photos.length?p.photos:[p.image])].filter(u=>/^https:\/\//i.test(String(u||''))).map(u=>this.photo(u,1200,-1));
    const t=String(p.type||''), type=p.hostel||/hostel/i.test(t)?'Hostel':t?t[0].toUpperCase()+t.slice(1):'Hotel';
    const facts=[type];
    if(p.stars) facts.push('★'.repeat(Math.min(5,p.stars)));
    facts.push(p.rating?`⭐ ${(+p.rating).toFixed(1)}${p.reviews?` (${(+p.reviews).toLocaleString('en-US')} reviews)`:''}`:'no rating yet');
    if(p.locationRating) facts.push(`Location ${p.locationRating} / 5`);
    const ll=this.ll(p), link=/^https?:\/\//i.test(String(p.link||''))&&!/booking\.com\/hotel\//i.test(p.link)?p.link:null;   // a Booking.com page is where Book goes
    return { photos:[...new Set(big)], facts,
      prices:(p.prices||[]).filter(x=>x&&x.source&&x.night>0).sort((a,b)=>a.night-b.night),
      map:ll?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(ll.join(',')):null,
      page:link?{label:/tripadvisor\./i.test(link)?'Reviews on Tripadvisor':'Hotel website',url:link}:null,
      description:p.description||'', amenities:p.amenities||[], nearby:(p.nearby||[]).filter(x=>x&&x.name),
      checkIn:p.checkIn||'', checkOut:p.checkOut||'' };
  },
  /* the place window (a modal dialog): every photo, swipe or ‹ ›, and the details.
     o: {nights, cur, book:{site,url}, action:{label,run}} — action is Save or Choose, depending on the page */
  open(p,o={}){
    const d=this.details(p), dlg=this.dialog(), esc=H.esc, n=o.nights||1, cur=o.cur||'EUR', tot=p.tot||p.total||(p.night?p.night*n:null), N=d.photos.length;
    const time=[d.checkIn&&`Check-in from ${esc(d.checkIn)}`,d.checkOut&&`check-out until ${esc(d.checkOut)}`].filter(Boolean).join(', ');
    dlg.innerHTML=`<div class="pd-photos">${N?`<div class="pd-track" tabindex="0" role="group" aria-label="Photos of ${esc(p.name)}">${d.photos.map((u,i)=>
        `<img src="${esc(u)}" alt="${esc(p.name)}, photo ${i+1} of ${N}" loading="${i<2?'eager':'lazy'}" decoding="async">`).join('')}</div>
        ${N>1?`<button type="button" class="pd-nav prev" aria-label="Previous photo">‹</button><button type="button" class="pd-nav next" aria-label="Next photo">›</button><span class="pd-count">1 / ${N}</span>`:''}`
        :`<div class="pd-none"><span aria-hidden="true">${/hostel/i.test(d.facts[0])?'🛏️':'🏨'}</span>No photos of this place</div>`}
        <button type="button" class="pd-close" data-close aria-label="Close">✕</button></div>
      <div class="pd-body">
        <h2 id="pdName">${esc(p.name)}</h2>
        <div class="s">${d.facts.map(esc).join(' · ')}</div>
        <div class="pd-price">${tot?`<b>${H.money(tot/n,cur)}</b> / night · ${H.money(tot,cur)} for ${n} night${n>1?'s':''}${p.source?` · cheapest on ${esc(p.source)}`:''}<span class="hint"> · city tax, if any, extra</span>`:'<span class="hint">No price for these dates</span>'}</div>
        ${d.description?`<p class="pd-about">${esc(d.description)}</p>`:''}
        ${d.prices.length>1?`<h3>Price per night on each site</h3><ul class="pd-list">${d.prices.map(x=>`<li><span>${esc(x.source)}</span><b>${H.money(x.night,cur)}</b></li>`).join('')}</ul>`:''}
        ${d.amenities.length?`<h3>Amenities</h3><div class="pd-tags">${d.amenities.map(a=>`<span>${esc(a)}</span>`).join('')}</div>`:''}
        ${time?`<h3>Arriving and leaving</h3><p>${time}</p>`:''}
        ${d.nearby.length?`<h3>Nearby</h3><ul class="pd-list">${d.nearby.map(x=>`<li><span>${esc(x.name)}</span><span class="hint">${esc(x.how)}</span></li>`).join('')}</ul>`:''}
        <div class="row pd-actions">${o.action?`<button type="button" class="btn ghost sm" data-act>${esc(o.action.label)}</button>`:''}
          ${d.map?`<a class="btn ghost sm" href="${esc(d.map)}" target="_blank" rel="noopener">🗺️ Map ↗</a>`:''}
          ${d.page?`<a class="btn ghost sm" href="${esc(d.page.url)}" target="_blank" rel="noopener">${esc(d.page.label)} ↗</a>`:''}
          ${o.book?`<a class="btn primary sm" href="${esc(o.book.url)}" target="_blank" rel="noopener">${esc(o.book.label)} ↗</a>`:''}</div>
      </div>`;
    const track=dlg.querySelector('.pd-track'), count=dlg.querySelector('.pd-count');
    if(track){
      const imgs=()=>track.querySelectorAll('img'), at=()=>Math.round(track.scrollLeft/(track.clientWidth||1));
      const sync=()=>{ const k=imgs().length; if(!k){ track.parentNode.querySelectorAll('.pd-nav,.pd-count').forEach(e=>e.remove());
          track.outerHTML='<div class="pd-none"><span aria-hidden="true">🏨</span>No photos of this place</div>'; return; }
        if(count) count.textContent=`${Math.min(at(),k-1)+1} / ${k}`; };
      imgs().forEach(i=>i.onerror=()=>{ i.remove(); sync(); });                 // a photo that will not load is left out
      track.addEventListener('scroll',sync,{passive:true});
      dlg.querySelectorAll('.pd-nav').forEach(b=>b.onclick=()=>{ const k=imgs().length, i=(at()+(b.classList.contains('next')?1:-1)+k)%k;
        track.scrollTo({left:i*track.clientWidth,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}); });
    }
    const act=dlg.querySelector('[data-act]'); if(act) act.onclick=()=>{ dlg.close(); o.action.run(); };
    if(typeof dlg.showModal==='function'){ if(!dlg.open) dlg.showModal(); } else dlg.setAttribute('open','');
    dlg.scrollTop=0; dlg.querySelector('.pd-close').focus();
  },
  dialog(){
    let d=document.getElementById('placeDlg'); if(d) return d;
    d=document.createElement('dialog'); d.id='placeDlg'; d.className='place-dlg'; d.setAttribute('aria-labelledby','pdName');
    d.addEventListener('click',e=>{ if(e.target===d||e.target.closest('[data-close]')) d.close(); });   // ✕, or a tap outside the window
    document.body.appendChild(d); return d;
  },
  links(c,adults){
    const q=encodeURIComponent(c.city);
    return [
      {name:'Hostelworld',color:'#f25621',ab:'Hw',url:`https://www.hostelworld.com/search?search_keywords=${q}&date_from=${c.ci}&date_to=${c.co}&number_of_guests=${adults}`},
      {name:'Booking: hostels',color:'#003580',ab:'B',url:`https://www.booking.com/searchresults.html?ss=${q}&checkin=${c.ci}&checkout=${c.co}&group_adults=${adults}&no_rooms=1&order=price&nflt=${encodeURIComponent('ht_id=203')}`},
      {name:'Booking: hotels',color:'#003580',ab:'B',url:`https://www.booking.com/searchresults.html?ss=${q}&checkin=${c.ci}&checkout=${c.co}&group_adults=${adults}&no_rooms=1&order=price&nflt=${encodeURIComponent('ht_id=204')}`},
      {name:'Google Hotels',color:'#34a853',ab:'G',url:`https://www.google.com/travel/search?q=${encodeURIComponent(`hostels and hotels in ${c.city} ${c.ci} to ${c.co}`)}`},
      {name:'Airbnb',color:'#ff385c',ab:'A',url:`https://www.airbnb.com/s/${q}/homes?checkin=${c.ci}&checkout=${c.co}&adults=${adults}`},
    ];
  },
};

/* ---------- the step-by-step wizard on the hotels page ---------- */
function renderStayWizard(box){
  const P=STAYS.plan();
  if(!P){
    if(!COSTS.list().length){ box.classList.add('hidden'); return; }
    const t=H.trip(), pax=(t.adults||1)+(t.children||0), G=COSTS.sum(t.currency,pax);
    box.classList.remove('hidden');
    box.innerHTML=`<div class="row"><h2 style="margin:0"><span class="ico">🧾</span>Trip cost</h2></div>
      <p class="sub" style="margin-top:6px">Buses, trains and other costs you added. Plan stays with 🏨 on a flight to see flights and stays here too.</p>
      ${costsBlock(G,t.currency)}
      <div class="st-total"><div class="grand"><small>Total</small><b>${H.money(G.total,t.currency)}</b><span>${H.money(G.total/pax,t.currency)} per person</span></div></div>`;
    wireCosts(box,t.currency,()=>renderStayWizard(box));
    return;
  }
  box.classList.remove('hidden');
  const title=document.getElementById('title');
  // only when the stay planner was opened on purpose; a plain hotel search keeps its own city in the title
  if(title&&location.hash==='#stays') title.innerHTML=`Stays for <em>${H.esc(P.cities.map(c=>c.city).join(' & '))}</em>`;
  const n=P.cities.length, step=Math.min(P.step||0,n), done=P.picks.filter(Boolean).length;
  const money=(v)=>H.money(v,P.cur), pax=(P.adults||1)+(P.children||0);
  const stepChips=P.cities.map((c,i)=>{ const pk=P.picks[i];
    return `<button type="button" class="st-chip${i===step?' on':''}${pk?' ok':''}" data-step="${i}">
      <span class="n">${pk?'✓':i+1}</span><span><b>${H.flag(c.cc)} ${H.esc(c.city)}</b><small>${H.short(H.parse(c.ci))} → ${H.short(H.parse(c.co))} · ${c.nights}n</small></span></button>`; }).join('<i class="st-arrow">→</i>')
    +`<i class="st-arrow">→</i><button type="button" class="st-chip${step>=n?' on':''}" data-step="${n}"><span class="n">Σ</span><span><b>Total</b><small>${done}/${n} chosen</small></span></button>`;

  let body='';
  if(step<n){
    const c=P.cities[step], kind=P.kind||'both';
    body=`<div class="st-head"><div><h3>Where to stay in ${H.flag(c.cc)} ${H.esc(c.city)}</h3>
        <p class="sub" style="margin:0">${H.nice(H.parse(c.ci))} → ${H.nice(H.parse(c.co))} · ${H.count(c.nights,'night')}${typeof WX!=='undefined'?' '+WX.badge({dest:c.code,dep:c.ci,ret:c.co}):''} · ${H.count(P.adults,'adult')}${P.children?' + '+H.count(P.children,'child','children'):''}</p></div>
        <div class="seg" id="stKind"><button type="button" data-k="both" class="${kind==='both'?'on':''}">Both</button><button type="button" data-k="hostel" class="${kind==='hostel'?'on':''}">Hostels</button><button type="button" data-k="hotel" class="${kind==='hotel'?'on':''}">Hotels</button></div></div>
      <div class="st-map hidden" id="stMap"></div>
      <div class="st-grid" id="stGrid"><div class="loading" style="grid-column:1/-1">Looking for places to stay in ${H.esc(c.city)}…</div></div>
      <div class="st-own"><b>Found somewhere yourself?</b>
        <div class="sites" style="margin:10px 0">${STAYS.links(c,P.adults).map(s=>`<a class="site" href="${H.esc(s.url)}" target="_blank" rel="noopener"><span class="dot" style="background:${s.color}">${s.ab}</span><span>${s.name}<small>${H.count(c.nights,'night')} ↗</small></span></a>`).join('')}</div>
        <form class="row" id="stManual"><input name="name" placeholder="Place name" required style="flex:2;min-width:180px"><input name="total" type="number" min="0" step="1" placeholder="Total for ${H.count(c.nights,'night')}" required style="flex:1;min-width:150px"><input name="link" type="url" placeholder="Link (optional)" style="flex:2;min-width:180px"><button class="btn primary sm">Use this</button></form>
        <p class="hint" style="margin-top:8px"><a href="#" id="stSkip">No booking needed here (friends, night bus…) → skip</a></p></div>`;
  }else{
    const stays=P.picks.reduce((s,p)=>s+(p?p.total:0),0), fl=P.flightPP?P.flightPP*pax:null, G=COSTS.sum(P.cur,pax), all=stays+G.total+(fl||0);
    body=`<h3>Your trip, all costs</h3>
      <div class="list">${P.cities.map((c,i)=>{ const p=P.picks[i];
        return `<div class="item${p?'':' missing'}"><div><div class="t">${H.flag(c.cc)} ${H.esc(c.city)} · ${H.count(c.nights,'night')}</div>
          <div class="s">${p?`${p.total===0&&!p.link?'🚌 No booking':p.manual?'🏠 Your pick':p.hostel?'🛏️ Hostel':'🏨 Hotel'} · ${p.link?`<a href="${H.esc(p.link)}" target="_blank" rel="noopener">${H.esc(p.name)} ↗</a>`:H.esc(p.name)}${p.rating?` · ⭐ ${(+p.rating).toFixed(1)}`:''}`:'Not chosen yet'} · ${H.short(H.parse(c.ci))} → ${H.short(H.parse(c.co))}</div></div>
          <div class="row"><span class="amt">${p?money(p.total):'—'}</span><button class="btn ghost sm" data-step="${i}">${p?'Change':'Choose'}</button></div></div>`; }).join('')}</div>
      ${costsBlock(G,P.cur)}
      <div class="st-total">
        <div><small>Stays</small><b>${money(stays)}</b></div>
        ${G.items.length?`<div><small>Buses, trains &amp; other</small><b>${money(G.total)}</b></div>`:''}
        ${fl!=null?`<div><small>Flights (${pax} traveller${pax>1?'s':''})</small><b>${money(fl)}</b></div>`:''}
        <div class="grand"><small>${fl!=null||G.items.length?'Whole trip':'Per person'}</small><b>${money(fl!=null||G.items.length?all:all/pax)}</b>${fl!=null||G.items.length?`<span>${money(all/pax)} per person</span>`:''}</div>
      </div>
      <p class="hint">Stay prices are for the whole stay as shown when you chose them; flight prices are from the option you picked. Confirm both when booking.</p>
      <div class="row end" style="margin-top:12px">${SHARE.btn(SHARE.plan(P,all),'Share trip',STAYS.cal(P))}<a class="btn ocean sm" href="things.html">🎟️ Things to do in ${P.cities.length>1?'these cities':H.esc(P.cities[0].city)} →</a></div>`;
    const B=STAYS.bookItems(P), bk=P.booked||{}, left=B.filter(x=>!bk[x.key]).length;
    if(B.length) body+=`<h3 style="margin-top:22px">Book your trip</h3>
      <p class="sub" style="margin:0 0 10px">Each link opens the airline or stay site with your dates filled in. Book one by one, or everything at once.</p>
      <div class="list">${B.map(x=>{ const on=!!bk[x.key];
        return `<div class="item"><div><div class="t">${x.kind==='flight'?'✈️':H.flag(x.cc)||'🏨'} ${H.esc(x.title)}${on?'<span class="stay-pill">Booked ✓</span>':''}</div><div class="s">${x.kind==='flight'?'Flight':'Stay'} · ${H.esc(x.sub)}</div></div>
          <div class="row"><a class="btn ${on?'ghost':'primary'} sm" href="${H.esc(x.url)}" target="_blank" rel="noopener">Book ↗</a><button type="button" class="btn ghost sm" data-booked="${x.key}">${on?'Undo':'Mark booked'}</button></div></div>`; }).join('')}</div>
      <div class="row" style="margin-top:12px"><button type="button" class="btn ocean" id="stBookAll"${left?'':' disabled'}>${left?`Book all ${left} at once ↗`:'All booked ✓'}</button><span class="hint">Opens one tab per booking. Allow pop-ups if your browser asks.</span></div>`;
  }
  box.innerHTML=`<div class="row"><h2 style="margin:0"><span class="ico">🧳</span>Stay planner</h2><span class="spacer"></span>
      <span class="hint">${H.esc(P.label)}</span><button class="btn ghost sm" id="stClear">✕ Clear plan</button></div>
    <div class="st-steps">${stepChips}</div>${body}`;
  if(step<n&&typeof WX!=='undefined'){ const c=P.cities[step]; WX.fill(box,[{dest:c.code,dep:c.ci,ret:c.co}]); }

  // events
  const go=i=>{ const p=STAYS.plan(); p.step=i; STAYS.save(p); renderStayWizard(box); box.scrollIntoView({behavior:'smooth',block:'start'}); };
  box.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>go(+b.dataset.step));
  box.querySelector('#stClear').onclick=()=>{ if(confirm('Clear this stay plan?')){ STAYS.clear(); renderStayWizard(box); } };
  const choose=pick=>{ const p=STAYS.plan(); p.picks[p.step]=pick; if(p.booked) delete p.booked['s'+p.step];   // a new place is not booked yet
    const next=p.cities.findIndex((_,i)=>i>p.step&&!p.picks[i]); p.step=next>=0?next:p.cities.length;
    STAYS.save(p); H.toast(`${pick.name} chosen ✓`); renderStayWizard(box); box.scrollIntoView({behavior:'smooth',block:'start'}); };
  if(step<n){
    const c=P.cities[step];
    box.querySelectorAll('#stKind [data-k]').forEach(b=>b.onclick=()=>{ const p=STAYS.plan(); p.kind=b.dataset.k; STAYS.save(p); renderStayWizard(box); });
    box.querySelector('#stManual').onsubmit=e=>{ e.preventDefault(); const f=e.target;
      choose({name:f.name.value.trim(),total:+f.total.value,link:/^https?:\/\//i.test(f.link.value)?f.link.value:'',manual:true}); };
    box.querySelector('#stSkip').onclick=e=>{ e.preventDefault(); choose({name:'No booking needed',total:0}); };
    fillSuggestions(box.querySelector('#stGrid'),c,P,choose);
  }else{
    wireCosts(box,P.cur,()=>renderStayWizard(box));
    box.querySelectorAll('[data-booked]').forEach(b=>b.onclick=()=>{ const p=STAYS.plan(), k=b.dataset.booked;
      p.booked=p.booked||{}; if(p.booked[k]) delete p.booked[k]; else p.booked[k]=true; STAYS.save(p); renderStayWizard(box); });
    const all=box.querySelector('#stBookAll');
    if(all) all.onclick=()=>{ const p=STAYS.plan(), bk=p.booked||{};
      const blocked=H.openLinks(STAYS.bookItems(p).filter(x=>!bk[x.key]).map(x=>x.url));
      H.toast(blocked?`Your browser blocked ${blocked} tab${blocked>1?'s':''}. Allow pop-ups for this page and try again`:'Opened every booking site. Mark each one booked when done ✓'); };
  }
}

/* buses, trains and other costs: one line each with ✕, and a field to add another (e.g. a transfer) */
function costsBlock(G,cur){
  const ic={bus:'🚌',train:'🚆',other:'🧾'};
  return `<h3 style="margin-top:18px">Buses, trains &amp; other</h3>
    <div class="list">${G.items.map(c=>`<div class="item"><div><div class="t">${ic[c.kind]||'🧾'} ${H.esc(c.title)}</div>
        <div class="s">${H.esc(c.sub||'')}${c.pp?`${c.sub?' · ':''}per person`:''}${c.fix?` + ${(+c.fix).toFixed(2)} ${H.esc(c.cur)} fee once a booking`:''}${c.cur!==cur?` · <b>other currency, not in the total</b>`:''}</div></div>
      <div class="row"><span class="amt">${H.money(c.price,c.cur)}</span><button type="button" class="btn ghost sm" data-cost-del="${H.esc(c.id)}" title="Remove" aria-label="Remove">✕</button></div></div>`).join('')
      ||'<div class="empty">Nothing yet. Press ➕ Trip cost on a ride on Buses or Trains, or add a cost here.</div>'}</div>
    <form class="row" id="costAdd" style="margin-top:8px"><input name="title" placeholder="Other cost, e.g. airport transfer" required maxlength="120" style="flex:2;min-width:180px">
      <input name="price" inputmode="decimal" placeholder="Price for everyone (${H.esc(cur)})" required style="flex:1;min-width:150px"><button class="btn ghost sm">+ Add</button></form>`;
}
function wireCosts(box,cur,rerender){
  box.querySelectorAll('[data-cost-del]').forEach(b=>b.onclick=()=>{ COSTS.remove(b.dataset.costDel); rerender(); });
  const f=box.querySelector('#costAdd');
  if(f) f.onsubmit=e=>{ e.preventDefault();
    const el=f.elements;   // not f.title: that is the form's own title
    if(!COSTS.add({kind:'other',title:el.title.value,price:el.price.value,cur})){ H.toast('Enter a price, e.g. 49.90'); el.price.focus(); return; }
    rerender(); };
}

async function fillSuggestions(grid,c,P,choose){
  if(c.ci<H.fmt(new Date())){ grid.innerHTML='<div class="empty" style="grid-column:1/-1">These dates have passed. Search the flights again for new dates.</div>'; return; }
  if(!(await STAYS.available())){
    grid.innerHTML=location.protocol==='about:'
      ? `<div class="empty" style="grid-column:1/-1">ℹ️ Hotel suggestions with prices need the local server, so they show only on the computer running <code>start.bat</code>.<br>Here, open one of the sites below, pick a place, and enter it; the totals still work.</div>`
      : `<div class="empty" style="grid-column:1/-1">Automatic suggestions with prices need the local server. Close the <code>start.bat</code> window and open it again.<br>Until then, open one of the sites below, pick a place, and enter it here; the totals still work.</div>`;
    return;
  }
  const ctrP=STAYS.centre(c.city+(c.cc?', '+c.cc:''));                 // asked while the hotels load
  let props;
  try{ props=await STAYS.search(c,Math.min(9,(P.adults||1)+(P.children||0)),P.cur); }   // a family's stay is priced for everyone, as the per-person split counts them
  catch(e){ if(grid.isConnected) grid.innerHTML=`<div class="empty" style="grid-column:1/-1">Could not load suggestions: ${H.esc(e.message)}. Use the sites below instead.</div>`; return; }
  const kind=P.kind||'both', short=STAYS.pick(props,kind,c.nights,12), full=STAYS.pick(props,kind,c.nights,36);
  if(!short.length){ grid.innerHTML=`<div class="empty" style="grid-column:1/-1">No ${kind==='hostel'?'hostels':kind==='hotel'?'hotels':'places'} found for these dates. Try another filter or the sites below.</div>`; return; }
  const ctr=await ctrP;
  if(grid.isConnected) drawSuggestions(grid,c,P,choose,short,full,ctr);   // else: another city, or the total, was opened while the places loaded
}

/* the cards; with more places than fit, a button at the end shows them all */
function drawSuggestions(grid,c,P,choose,list,full,ctr){
  const cur=P.cur, pick=P.picks[P.cities.indexOf(c)], more=full.length-list.length, mid=ctr||STAYS.mid(full);
  const far=h=>{ const ll=STAYS.ll(h); if(!ll||!mid) return ''; const d=STAYS.km(ll,mid);
    return `<div class="s">📍 ${d<1?Math.round(d*20)*50+' m':d.toFixed(1)+' km'} to ${ctr?'the centre':'the middle of these places'}</div>`; };
  grid.innerHTML=list.map((h,i)=>`<div class="st-card${pick&&pick.name===h.name?' chosen':''}" data-card="${i}">
      <button type="button" class="st-img" data-open="${i}" aria-label="Photos and details: ${H.esc(h.name)}"${h.image?` style="background-image:url('${H.esc(STAYS.photo(h.image))}'),linear-gradient(135deg,var(--lagoon),var(--sun-l))"`:''}><span class="st-type">${h.hostel?'🛏️ Hostel':'🏨 Hotel'}</span>${(h.photos||[]).length>1?`<span class="st-count">📷 ${h.photos.length}</span>`:''}</button>
      <div class="st-body"><b class="st-name"><button type="button" class="pl-name" data-open="${i}">${H.esc(h.name)}</button></b>
        <div class="s">${h.stars?'★'.repeat(Math.min(5,h.stars))+' · ':''}${h.rating?`⭐ ${(+h.rating).toFixed(1)}${h.reviews?` (${h.reviews.toLocaleString('en-US')})`:''}`:'no rating yet'}</div>${far(h)}
        ${h.noPrice
          ?`<div class="st-price"><span>No price found for these dates. Check it, then enter the total:</span></div>
            <div class="row" style="gap:6px;margin-top:6px"><input type="number" min="0" step="1" placeholder="Total ${H.esc(cur)}" data-p="${i}" style="width:110px;padding:8px 10px">
            <button class="btn primary sm" data-i="${i}">Choose</button><a class="btn ghost sm" href="${H.esc(h.link||`https://www.google.com/travel/search?q=${encodeURIComponent(h.name+' '+c.city)}`)}" target="_blank" rel="noopener">Check price ↗</a></div>`
          :`<div class="st-price"><b>${H.money(h.tot,cur)}</b><span>${H.money(h.tot/c.nights,cur)} / night${h.source?` · ${H.esc(h.source)}`:''}</span></div>
            <div class="row" style="gap:6px;margin-top:8px"><button class="btn primary sm" data-i="${i}">Choose</button>${h.link?`<a class="btn ghost sm" href="${H.esc(h.link)}" target="_blank" rel="noopener">View ↗</a>`:''}</div>`}
      </div></div>`).join('')
    +(more>0?`<div style="grid-column:1/-1;text-align:center"><button type="button" class="btn ghost sm" data-more>Show ${more} more place${more>1?'s':''}</button></div>`:'');
  const mb=grid.querySelector('[data-more]'); if(mb) mb.onclick=()=>drawSuggestions(grid,c,P,choose,full,full,ctr);
  // the photo or the name opens the place window: all photos and details; Choose there is the card's Choose
  const bo={city:c.city,ci:c.ci,co:c.co,adults:P.adults||1,children:P.children||0,rooms:1,cur:P.cur};   // Book opens in the currency shown
  grid.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{ const i=+b.dataset.open, h=list[i];
    STAYS.open(h,{nights:c.nights,cur,book:STAYS.book(h,bo),
      action:h.noPrice?null:{label:'Choose this place',run:()=>grid.querySelector(`[data-i="${i}"]`).click()}}); });
  drawStayMap(grid.parentNode.querySelector('#stMap'),grid,list,c,P,mid,!!ctr);
  grid.querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>{ const i=+b.dataset.i, h=list[i];
    let total=h.tot;
    if(h.noPrice){ const inp=grid.querySelector(`[data-p="${i}"]`); total=parseFloat(inp.value);
      if(!(total>=0)){ H.toast('Enter the total price you found first'); inp.focus(); return; } }
    // where to book it later: the same place Book opens, at the price chosen (the place's own site or Tripadvisor page has neither)
    const bk=STAYS.book(h,bo), link=bk.keep||bk.url;
    choose({name:h.name,total:Math.round(total),link,rating:h.rating,hostel:h.hostel,image:h.image}); });
}

/* one map with every suggestion as a price pin (per night) and the centre; a pin click shows its card */
async function drawStayMap(box,grid,list,c,P,ctr,known){
  if(!box) return;
  const run=box._run=(box._run||0)+1;                                  // a newer draw or STAYS.mapGone(box) makes this one stale
  if(box._map){ box._map.remove(); box._map=null; }                   // each box keeps its own map, so two maps on one page live side by side
  if(box._themeObs){ box._themeObs.disconnect(); box._themeObs=null; }
  const pts=list.map((h,i)=>({h,i,ll:STAYS.ll(h)})).filter(x=>x.ll);
  if(!pts.length){ box.classList.add('hidden'); return; }
  let gl; try{ gl=await STAYS.maplibre(); }catch(e){ box.classList.add('hidden'); return; }
  if(box._run!==run||!box.isConnected||!grid.isConnected) return;     // the planner or a new search moved on while the map loaded
  box.classList.remove('hidden');
  box.innerHTML=`<div class="st-map-canvas"></div><div class="st-map-key"><span class="st-key hotel">Hotel</span><span class="st-key hostel">Hostel</span><span class="st-key cheap">Cheapest</span>
    <span class="hint">Prices per night · ⭐ ${known?'city centre':'middle of these places'}</span></div>`;
  const lnglat=ll=>[ll[1],ll[0]];                                        // STAYS.ll gives [lat,lng]; MapLibre wants [lng,lat]
  const all=[...pts.map(x=>x.ll),...(ctr?[ctr]:[])], b=new gl.LngLatBounds(lnglat(all[0]),lnglat(all[0]));
  all.forEach(ll=>b.extend(lnglat(ll)));
  let m;
  try{ m=box._map=new gl.Map({container:box.firstElementChild,style:STAYS.mapStyle(),bounds:b,fitBoundsOptions:{padding:{top:60,bottom:28,left:48,right:48},maxZoom:16},
    maxZoom:19,dragRotate:false,pitchWithRotate:false,touchPitch:false,attributionControl:{compact:true}}); }
  catch(e){ box.classList.add('hidden'); return; }                       // no WebGL: hide the map, as before
  m.touchZoomRotate.disableRotation();
  m.addControl(new gl.NavigationControl({showCompass:false}),'top-right');
  box._themeObs=new MutationObserver(()=>m.setStyle(STAYS.mapStyle()));  // follow the light/dark toggle live
  box._themeObs.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  const prices=pts.filter(x=>!x.h.noPrice).map(x=>x.h.tot).sort((a,b)=>a-b), cut=prices.length?prices[Math.min(2,prices.length-1)]:-1;
  const pin=(html,cls,title)=>{ const el=document.createElement('div'); el.className='st-pin-wrap';
    el.innerHTML=`<span class="st-pin ${cls}">${html}</span>`; if(title) el.title=title; return el; };
  if(ctr) new gl.Marker({element:pin(`⭐ ${known?'Centre':'Middle'}`,'centre'),anchor:'bottom'}).setLngLat(lnglat(ctr)).addTo(m);
  pts.forEach(({h,i,ll})=>{
    const cls=(h.hostel?'hostel':'hotel')+(!h.noPrice&&h.tot<=cut?' cheap':'');
    const el=pin(h.noPrice?'?':H.esc(H.money(h.tot/c.nights,P.cur)),cls,h.name);
    el.addEventListener('mouseenter',()=>el.style.zIndex=2); el.addEventListener('mouseleave',()=>el.style.zIndex='');
    el.addEventListener('click',()=>{ const card=grid.querySelector(`[data-card="${i}"]`); if(!card) return;
      card.scrollIntoView({behavior:'smooth',block:'center'}); card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash'); });
    new gl.Marker({element:el,anchor:'bottom'}).setLngLat(lnglat(ll)).addTo(m);
  });
}
