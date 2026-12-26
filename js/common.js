/* ============ Heybe — shared helpers ============ */
const H = {
  parse(s){ if(!s) return null; const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d); },
  fmt(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); },
  add(d,n){ const x=new Date(d); x.setDate(x.getDate()+n); return x; },
  diff(a,b){ return Math.round((b-a)/864e5); },
  nice(d){ return d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}); },
  short(d){ return d.toLocaleDateString('en-GB',{day:'numeric',month:'short'}); },
  dow(d){ return d.toLocaleDateString('en-GB',{weekday:'short'}); },
  time(iso){ return iso?iso.slice(11,16):''; },
  load(k,def){ try{ const v=JSON.parse(localStorage.getItem('heybe.'+k)); return v ?? def; }catch(e){ return def; } },
  /* an opened popover (suggestions, visa, airlines) is moved left when it would run past the right edge of the screen */
  fit(pop){ pop.style.marginLeft=''; const l=pop.getBoundingClientRect().left, over=l+pop.offsetWidth-(document.documentElement.clientWidth-8);
    if(over>0) pop.style.marginLeft=-Math.min(over,Math.max(0,l-8))+'px'; },
  /* a saved list; anything else (broken or old data) reads as an empty list */
  list(k){ const v=H.load(k,[]); return Array.isArray(v)?v:[]; },
  save(k,v){ try{ localStorage.setItem('heybe.'+k,JSON.stringify(v)); }catch(e){} },
  money(n,cur){ if(n==null||isNaN(n)) return '—'; return (cur||H.trip().currency||'EUR')+' '+Math.round(n).toLocaleString('en-US'); },
  esc(s){ return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); },
  /* "1 night", "2 nights"; many: an irregular plural ("children") */
  count(n,one,many){ return n+' '+(n===1?one:many||one+'s'); },
  /* a button with a menu under it (visa, airlines): its button opens and closes it, a click outside or Escape closes it */
  menu(host){
    const btn=host.querySelector('.ms-btn'), set=open=>{ host.classList.toggle('open',open); btn.setAttribute('aria-expanded',open); };
    set(false);
    btn.onclick=()=>{ set(!host.classList.contains('open')); H.fit(host.querySelector('.ms-pop')); };
    document.addEventListener('click',e=>{ if(!host.contains(e.target)) set(false); });
    document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&host.classList.contains('open')){ set(false); btn.focus(); } });
  },
  /* typed so far: the start of a word for Anywhere ("a", "her y", "every"), not of a place ("Amsterdam") — Enter picks the first suggestion */
  wantsAnywhere(q){ q=String(q||'').replace(/^🌍\s*/,'').trim().toLowerCase(); return !q||['anywhere','her yer','heryer','everywhere','worldwide'].some(w=>w.startsWith(q)); },
  toast(msg){ let t=document.querySelector('.toast'); if(!t){ t=document.createElement('div'); t.className='toast'; document.body.appendChild(t); }
    t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),2600); },
  /* open each http(s) link in its own tab; returns how many the browser blocked
     (no 'noopener' feature: with it window.open always returns null, so cut the opener by hand) */
  openLinks(urls){ let blocked=0;
    urls.filter(u=>/^https?:\/\//i.test(u||'')).forEach(u=>{ const w=window.open(u,'_blank'); if(!w) blocked++; else try{ w.opener=null; }catch(e){} });
    return blocked; },

  /* the current trip, shared by all pages */
  trip(){
    const today=new Date(); today.setHours(0,0,0,0);
    const def={ from:'NUE', to:'ANY', city:'', tripType:'rt',
      start:H.fmt(H.add(today,30)), end:H.fmt(H.add(today,37)), flex:2, nearby:true,
      adults:2, children:0, cabin:'economy', rooms:1, currency:'EUR', chosen:null, minNights:0 };
    const t=Object.assign(def, H.load('trip',{}));
    // a saved trip whose dates have passed moves to a week from today, keeping its length
    if(H.parse(t.start)<today){
      const len=Math.max(1,H.diff(H.parse(t.start),H.parse(t.end)||H.parse(t.start)));
      t.start=H.fmt(H.add(today,7)); t.end=H.fmt(H.add(today,7+len)); t.chosen=null;
      H.save('trip',t);
    }
    return t;
  },
  setTrip(patch){ const t=Object.assign(H.trip(),patch); H.save('trip',t); return t; },

  /* read the airport code from an autocomplete input (or a typed "NUE" / "Anywhere") */
  codeOf(input){
    const v=(input.value||'').trim();
    if(input.dataset.code && input.value===input.dataset.label) return input.dataset.code;
    if(/anywhere|her ?yer|🌍/i.test(v)) return 'ANY';
    const hit=AP.search(v,1,false)[0];
    if(hit&&AP.norm(hit.city||hit.name||'')===AP.norm(v)) return hit.code;   // "Kos" is the Greek island (KGS), not the airport code KOS in Cambodia
    const m=v.match(/^([A-Za-z]{3})\b/); if(m && AP.byCode(m[1].toUpperCase())) return m[1].toUpperCase();
    return hit?hit.code:'';
  },
  cityOf(code){ if(code==='ANY') return 'Anywhere'; const a=AP.byCode(code); return a?(a.isCountry?a.country:a.city||a.name):code; },
  hotelCity(code){ return code==='ANY'?'':H.cityOf(code); },
  isCountry(code){ return /^C:[A-Z]{2}$/.test(code||''); },
  /* destination mode = list of deals (anywhere / a country / from a country) instead of a date grid */
  isDealMode(t){ return t.to==='ANY'||t.from==='ANY'||H.isCountry(t.to)||H.isCountry(t.from); },
  /* airline from a flight number ("FR7937" → FR); Ryanair fares without a number are FR */
  carrier(fn){ const m=String(fn||'').match(/^([A-Z0-9]{2})\s*\d/); return m?m[1]:'FR'; },
  /* airline of a fare: its own code when the source gives one (a fare can come without a flight number).
     Ryanair fares come without a number: FR. Another source's fare with neither (Kiwi's city list): null, not known yet */
  alOf(d){ if(d&&d.airline) return d.airline; const m=String(d&&d.outFlight||'').match(/^([A-Z0-9]{2})\s*\d/);
    return m?m[1]:d&&d.src&&d.src!=='ryanair'?null:'FR'; },
  /* Ryanair group fare (live Ryanair, or a Ryanair group flight resold by Kiwi.com) */
  RY:['FR','RK','AL','RR','OE'],
  isRyanair(d){ const ry=H.RY; return !d.src||d.src==='ryanair'||ry.includes(H.alOf(d))||ry.includes(d.inAirline); },
  /* Airlines menu: is airline c ticked under the filter {noRyanair,sel}? ("All airlines" = every box ticked) */
  alTicked(c,{noRyanair,sel}={}){ return sel&&sel.size?sel.has(c):!(noRyanair&&H.RY.includes(c)); },
  /* Airlines menu: the filter for the ticked boxes. Ryanair unticked = "Without Ryanair" (its days show the other airline);
     every other box ticked = no airline list; nothing ticked = show nothing */
  alFromTicks(codes,ticked){
    const t=new Set(ticked), noRyanair=codes.some(c=>H.RY.includes(c))&&!ticked.some(c=>H.RY.includes(c));
    const need=codes.filter(c=>!(noRyanair&&H.RY.includes(c)));
    return {noRyanair, sel:!t.size?new Set(['-']):need.every(c=>t.has(c))?new Set():t};
  },
  /* a multi-city trip under the airline filter: every leg passes (a Ryanair leg may switch to its same-day .alt), or null */
  filterTrip(it,f={}){
    if(!f.noRyanair&&!(f.sel&&f.sel.size)) return it;
    const legs=it.legs.map(l=>H.pickFare(l,f)); if(legs.some(l=>!l)) return null;
    if(legs.every((l,i)=>l===it.legs[i])) return it;
    const day=l=>H.parse(String(l.dep).slice(0,10));   // the flight home may move to another day in its window
    return {...it,legs,total:legs.reduce((s,l)=>s+l.price,0),nights:legs.slice(1).map((l,i)=>H.diff(day(legs[i]),day(l))),end:String(legs[legs.length-1].dep).slice(0,10)};
  },
  /* multi-city: the cheapest flight home leaving minN..maxN days after day (not after latest). When that is Ryanair,
     the cheapest other airline in the same window rides along as .alt (maybe another day) for the airline filter. */
  homeFare(prices,day,minN,maxN,latest){ let best=null, other=null;
    for(let n=minN;n<=maxN;n++){ const ds=H.fmt(H.add(day,n)); if(ds>latest) break; const p=prices[ds]; if(!p) continue;
      if(!best||p.price<best.price) best={...p,day:ds};
      const x=[p,p.alt].find(v=>v&&!H.isRyanair(v)); if(x&&(!other||x.price<other.price)) other={...x,day:ds}; }
    if(best&&H.isRyanair(best)) best.alt=other;
    return best;
  },
  /* the fare to show for a day under the airline filter: the day's fare, or the other airline kept in .alt, or null */
  pickFare(v,{noRyanair,sel}={}){
    if(!v) return null;
    // an airline not known yet (a Kiwi.com fare not named yet) is no unticked airline: it stays
    // ('-': nothing ticked, so nothing shows, an unknown airline neither)
    const ok=x=>{ const a=x&&H.alOf(x); return x&&!(noRyanair&&H.isRyanair(x))&&!(sel&&sel.size&&(a==null?sel.has('-'):!sel.has(a))); };
    return ok(v)?v:ok(v.alt)?v.alt:null;
  },
  /* keep the cheapest fare per key in map m; when that is Ryanair, remember the cheapest other airline as .alt */
  keepBest(m,k,d){
    const cur=m.get(k), pool=[cur,cur&&cur.alt,d].filter(Boolean);
    const top=pool.reduce((a,b)=>b.pp<a.pp?b:a), other=pool.filter(x=>!H.isRyanair(x)).reduce((a,b)=>!a||b.pp<a.pp?b:a,null);
    pool.forEach(x=>{ delete x.alt; });
    if(other&&other!==top&&H.isRyanair(top)) top.alt=other;
    m.set(k,top);
  },
  /* trip details passed in the page address (?from=nue&to=ist&start=…): only known places and real dates are kept */
  urlPatch(qp){
    const patch={}, place=v=>{ const c=String(v||'').toUpperCase(); return c==='ANY'||AP.byCode(c)?c:''; };
    const day=v=>{ if(!/^\d{4}-\d{2}-\d{2}$/.test(v||'')) return ''; const d=H.parse(v); return H.fmt(d)===v?v:''; };
    ['from','to'].forEach(k=>{ const c=place(qp.get(k)); if(c) patch[k]=c; });
    ['start','end'].forEach(k=>{ const d=day(qp.get(k)); if(d) patch[k]=d; });
    return patch;
  },
  /* dates from a link, made to fit trip t: a new start moves the end along (same length), an end before the start is dropped */
  fixDates(patch,t){
    const p={...patch};
    if(p.start){ if(!(p.end>p.start)) p.end=H.fmt(H.add(H.parse(p.start),Math.max(1,H.diff(H.parse(t.start),H.parse(t.end))))); }
    else if(p.end&&p.end<=t.start) delete p.end;
    return p;
  },
  alLogo(code,withName){ code=code||'FR'; const n=AIRLINES[code]||code;    // code: an IATA code, or an airline's name when Google gave no code
    const img=/^[A-Z0-9]{2}$/.test(code)?`<img src="https://pics.avs.io/64/64/${code}.png" alt="${H.esc(n)}" loading="lazy">`:'';
    return `<span class="al" title="${H.esc(n)}">${img}${withName||!img?`<b>${H.esc(n)}</b>`:''}</span>`; },
  flag(cc){ return /^[A-Za-z]{2}$/.test(cc||'')?`<img class="flag" src="https://flagcdn.com/w40/${cc.toLowerCase()}.png" alt="${cc}" loading="lazy">`:''; },
};

/* IATA airline codes → names */
const AIRLINES={FR:'Ryanair',RK:'Ryanair UK',AL:'Malta Air (Ryanair)',RR:'Buzz (Ryanair)',OE:'Lauda Europe (Ryanair)',
  W6:'Wizz Air',PC:'Pegasus',XQ:'SunExpress',TK:'Turkish Airlines',EW:'Eurowings',LH:'Lufthansa',U2:'easyJet',DE:'Condor',VY:'Vueling',
  VF:'AJet',GQ:'Sky Express',CA:'Air China',W4:'Wizz Air Malta',EI:'Aer Lingus',SK:'SAS',AZ:'ITA Airways',LO:'LOT',OU:'Croatia Airlines',JU:'Air Serbia',FZ:'flydubai',QR:'Qatar Airways',EK:'Emirates',KK:'AtlasGlobal',X3:'TUIfly',BY:'TUI',V7:'Volotea',EN:'Air Dolomiti','4U':'Germanwings',OS:'Austrian',LX:'SWISS',KL:'KLM',AF:'Air France',BA:'British Airways',IB:'Iberia',A3:'Aegean',TP:'TAP Portugal',
  EY:'Etihad Airways',UX:'Air Europa',SN:'Brussels Airlines',BT:'airBaltic',FB:'Bulgaria Air',RO:'TAROM',SU:'Aeroflot',MS:'EgyptAir',AT:'Royal Air Maroc',ET:'Ethiopian Airlines',SV:'Saudia',G9:'Air Arabia',J2:'Azerbaijan Airlines',PS:'UIA',H4:'HiSky',D8:'Norwegian',DY:'Norwegian',BJ:'Nouvelair',TU:'Tunisair',OR:'TUI',
  XC:'Corendon',AC:'Air Canada',AY:'Finnair',AA:'American Airlines',KM:'KM Malta Airlines','4Y':'Discover Airlines',ZQ:'German Airways',VL:'Lufthansa City Airlines',W9:'Wizz Air UK',MW:'Malta Air',A4:'Azimuth'};

/* ---------- airport database + search ---------- */
const AP = (()=>{
  let list=null, map=null, countries=null;
  const dnOf=lang=>{ try{ const dn=new Intl.DisplayNames([lang],{type:'region'}); return c=>{ try{ return dn.of(c); }catch(e){ return c; } }; }catch(e){ return c=>c; } };
  const countryName=dnOf('en'), countryTr=dnOf('tr'), countryDe=dnOf('de');
  /* big cities under their Turkish and German (and local) names, so "Wien" finds Vienna, not Poznań */
  const CITY_NAMES={Milan:'Mailand,Milano',Munich:'Münih,München',Vienna:'Wien,Viyana',Geneva:'Genf,Cenevre,Genève',Zurich:'Zürich,Zürih',
    London:'Londra',Lisbon:'Lissabon,Lizbon,Lisboa',Copenhagen:'Kopenhagen,Kopenhag,København',Brussels:'Brüssel,Brüksel,Bruxelles',
    Rome:'Rom,Roma',Athens:'Athen,Atina',Venice:'Venedig,Venedik,Venezia',Florence:'Florenz,Floransa,Firenze',Naples:'Neapel,Napoli',
    Warsaw:'Warschau,Varşova,Warszawa',Moscow:'Moskau,Moskova',Prague:'Prag,Praha',Cologne:'Köln',Belgrade:'Belgrad',
    Bucharest:'Bukarest,Bükreş',Budapest:'Budapeşte',Sofia:'Sofya',Thessaloniki:'Saloniki,Selanik',Seville:'Sevilla',Nice:'Nizza',
    Marseille:'Marsilya',Edinburgh:'Edinburg',Stockholm:'Stokholm',Krakow:'Krakau,Kraków',Cairo:'Kairo,Kahire',Tbilisi:'Tiflis',
    Baku:'Bakü',Beirut:'Beyrut',Marrakesh:'Marrakesch,Marakeş,Marrakech',Casablanca:'Kazablanka',Larnaca:'Larnaka',
    Nicosia:'Lefkoşa,Ercan',Sarajevo:'Saraybosna',Skopje:'Üsküp',Tirana:'Tiran',Mykonos:'Mikonos',Rhodes:'Rhodos,Rodos',
    Heraklion:'Kreta,Girit,Iraklio',Corfu:'Korfu,Kerkyra',Santorini:'Santorin,Thira',Antwerp:'Antwerpen',Strasbourg:'Straßburg',
    Turin:'Torino',Gothenburg:'Göteborg','Palma de Mallorca':'Mallorca,Malorka'};
  const norm=s=>String(s||'').toLowerCase().replace(/ı/g,'i').replace(/ß/g,'ss').normalize('NFD').replace(/[̀-ͯ]/g,'');
  function build(){
    if(list) return;
    list=(typeof AIRPORT_DB!=='undefined'?AIRPORT_DB:[]).map(a=>{
      const o={code:a[0],city:a[1],name:a[2],cc:a[3],size:a[4],kw:a[5],lat:a[6],lon:a[7],country:countryName(a[3])};
      o.ncity=norm(o.city); o.nalias=(CITY_NAMES[o.city]||'').split(',').filter(Boolean).map(norm); o.nname=norm(o.name); o.nkw=norm(o.kw); o.nall=norm(`${o.city} ${o.name} ${o.kw} ${o.country}`);
      return o; });
    map=new Map(list.map(a=>[a.code,a]));
    // one entry per country: code "C:ES"; searchable in English, Turkish and German
    const cm=new Map();
    list.forEach(a=>{ if(!cm.has(a.cc)) cm.set(a.cc,{code:'C:'+a.cc,cc:a.cc,country:a.country,isCountry:true,count:0,
        names:[a.country,countryTr(a.cc),countryDe(a.cc)].map(norm)});
      if(a.size!=='s') cm.get(a.cc).count++; });
    countries=[...cm.values()]; countries.forEach(c=>map.set(c.code,c));
  }
  const rank={l:0,m:1,s:2};
  return {
    norm,
    byCode(c){ build(); return map.get(c); },
    /* bigger airports of a country, large first */
    inCountry(cc,max=30){ build(); return list.filter(a=>a.cc===cc&&a.size!=='s').sort((x,y)=>rank[x.size]-rank[y.size]).slice(0,max); },
    search(q,limit=8){
      build(); const n=norm(q).trim(); if(!n) return [];
      const out=[];
      if(n.length>=2) for(const c of countries){
        if(c.names.some(x=>x.startsWith(n))) out.push([1,c]);
        else if(n.length>=4&&c.names.some(x=>x.includes(n))) out.push([7,c]);
      }
      for(const a of list){
        let s=null;
        if(a.ncity===n) s=-1/6;   // exact city name ("Kos") beats an airport code that happens to match
        else if(a.nalias.includes(n)) s=-1/6;   // "Roma" is Rome, not Roma in Australia
        else if(n.length===3 && a.code.toLowerCase()===n) s=0;
        else if(a.ncity.startsWith(n)||a.nalias.some(x=>x.startsWith(n))) s=1;
        else if(a.nkw.split(',').some(k=>k.trim().startsWith(n))) s=1.5;   // keyword-only ("Palmaseca") ranks below a city
        else if(a.nname.startsWith(n)) s=2;
        else if(a.nall.includes(n)) s=3;
        if(s!==null) out.push([s*3+rank[a.size]-(a.nname.includes(n)?0.1:0),a]);   // tie: Venice -> VCE before TSF
      }
      return out.sort((x,y)=>x[0]-y[0]).slice(0,limit).map(x=>x[1]);
    },
    /* larger airports within km of a given airport */
    near(code,km=250,max=5){
      build(); const o=map.get(code); if(!o) return [];
      const R=6371, rad=x=>x*Math.PI/180;
      const dist=a=>{ const dLa=rad(a.lat-o.lat), dLo=rad(a.lon-o.lon);
        const h=Math.sin(dLa/2)**2+Math.cos(rad(o.lat))*Math.cos(rad(a.lat))*Math.sin(dLo/2)**2; return 2*R*Math.asin(Math.sqrt(h)); };
      return list.filter(a=>a.code!==code&&a.size!=='s').map(a=>({a,d:dist(a)})).filter(x=>x.d<=km)
        .sort((x,y)=>x.d-y.d).slice(0,max).map(x=>Object.assign({km:Math.round(x.d)},x.a));
    },
  };
})();

function airportLabel(code){
  if(code==='ANY') return '🌍 Anywhere';
  const a=AP.byCode(code); if(a&&a.isCountry) return `${a.country} — all airports`;
  return a?`${a.code} — ${a.city||a.name}, ${a.country}`:(code||'');
}

/* autocomplete for <input data-ac> ; add data-anywhere to offer "Anywhere" */
function setAirport(input,code){ input.value=airportLabel(code); input.dataset.code=code; input.dataset.label=input.value; }
function attachAutocomplete(input){
  const box=document.createElement('div'); box.className='ac-wrap';
  input.parentNode.insertBefore(box,input); box.appendChild(input);
  const ul=document.createElement('ul'); ul.className='ac'; box.appendChild(ul);
  let items=[], idx=-1;
  const anyOk=input.hasAttribute('data-anywhere');
  function show(){
    const q=input.value===input.dataset.label?'':input.value;
    items=AP.search(q,8);
    const anyItem={code:'ANY'};
    if(anyOk && H.wantsAnywhere(q)) items=[anyItem,...items];
    if(!items.length){ ul.innerHTML=q?'<li class="none">No match — try a city, country or 3-letter code</li>':'<li class="none">Type a city, country, airport or code…</li>'; ul.classList.add('open'); H.fit(ul); return; }
    ul.innerHTML=items.map((a,i)=>a.code==='ANY'
      ? `<li data-i="${i}" class="any"><span class="cd">🌍</span><span><b>Anywhere</b><small>Every city with a direct flight, live prices</small></span></li>`
      : a.isCountry
      ? `<li data-i="${i}" class="any"><span class="cd">${H.flag(a.cc)||a.cc}</span><span><b>${H.esc(a.country)}</b><small>Whole country · ${a.count||'all'} airport${a.count===1?'':'s'}</small></span></li>`
      : `<li data-i="${i}"><span class="cd">${a.code}</span><span><b>${H.esc(a.city||a.name)}</b><small>${H.flag(a.cc)} ${H.esc(a.name)}, ${H.esc(a.country)}</small></span></li>`).join('');
    idx=-1; ul.classList.add('open'); H.fit(ul);
  }
  function pick(i){ const a=items[i]; if(!a) return; setAirport(input,a.code); ul.classList.remove('open'); input.dispatchEvent(new Event('change',{bubbles:true})); }
  input.setAttribute('autocomplete','off');
  input.addEventListener('focus',()=>{ input.select(); show(); });
  input.addEventListener('input',show);
  input.addEventListener('keydown',e=>{
    if(!ul.classList.contains('open')) return;
    const lis=ul.querySelectorAll('li[data-i]');
    if(e.key==='ArrowDown'){ idx=Math.min(idx+1,lis.length-1); e.preventDefault(); }
    else if(e.key==='ArrowUp'){ idx=Math.max(idx-1,0); e.preventDefault(); }
    else if(e.key==='Enter'){
      if(idx<0&&input.value===input.dataset.label){ ul.classList.remove('open'); return; }   // nothing typed: keep the airport (Anywhere is only first in the list)
      if(lis.length){ pick(idx<0?0:idx); e.preventDefault(); } return; }
    else if(e.key==='Escape'){ ul.classList.remove('open'); return; }
    lis.forEach((li,i)=>li.classList.toggle('hl',i===idx));
  });
  ul.addEventListener('mousedown',e=>{ const li=e.target.closest('li[data-i]'); if(li){ e.preventDefault(); pick(+li.dataset.i); } });
  input.addEventListener('blur',()=>setTimeout(()=>{ ul.classList.remove('open');
    if(input.value && input.value!==input.dataset.label){ const c=H.codeOf(input); if(c) setAirport(input,c); } },120));
}

/* ---------- network: every request times out, and a newer search cancels the older one ----------
   NET.begin(channel) aborts that channel's previous search and returns the signal for the new one;
   pass it down as `signal`, so cancelled searches stop sending requests instead of queueing up. */
const NET = {
  TIMEOUT:15000,
  _ctl:{},
  begin(ch){ this.cancel(ch); return (this._ctl[ch]=new AbortController()).signal; },
  cancel(ch){ if(this._ctl[ch]){ this._ctl[ch].abort(); delete this._ctl[ch]; } },
  check(signal){ if(signal&&signal.aborted) throw new Error('cancelled'); },
  FAILED:Symbol('failed'),   // set on a per-day result when a month could not be loaded (as opposed to: no flights)
  /* fetch + JSON body under one timer (a stalled body can hang too): {ok,status,data} */
  /* the local server (start.bat): same address when the page comes from it, else 127.0.0.1:8080 (page opened as a file, or inside Streamlit) */
  SERVER:/^https?:$/.test(location.protocol)?'':'http://127.0.0.1:8080',
  async json(url,opts={},ms=this.TIMEOUT){
    if(url.startsWith('/')) url=this.SERVER+url;
    const outer=opts.signal; this.check(outer);
    const ctl=new AbortController(), stop=()=>ctl.abort();
    const t=setTimeout(stop,ms); if(outer) outer.addEventListener('abort',stop,{once:true});
    try{ const r=await fetch(url,{...opts,signal:ctl.signal}); let data=null; try{ data=await r.json(); }catch(e){ if(ctl.signal.aborted) throw e; }
      return {ok:r.ok,status:r.status,data}; }
    catch(e){ if(outer&&outer.aborted) throw new Error('cancelled'); if(ctl.signal.aborted) throw new Error('Request timed out'); throw e; }
    finally{ clearTimeout(t); if(outer) outer.removeEventListener('abort',stop); }
  },
};

/* ---------- Ryanair live fares (public fare-finder API, allows browser access) ---------- */
const RYANAIR = {
  base:'https://services-api.ryanair.com/farfnd/v4',
  /* the currency Ryanair answers in: it has no TRY prices and answers those in EUR (checked Dec 2026; the others as asked).
     Kiwi is asked in the same one wherever their fares are compared or added up */
  cur:c=>c==='TRY'?'EUR':c,
  async get(path,params,signal){
    const u=this.base+path+'?'+new URLSearchParams(params);
    const r=await NET.json(u,{signal}); if(!r.ok) throw new Error('Ryanair '+r.status); return r.data||{};
  },
  /* cheapest round trip to every destination (or one, if `to` given) */
  async roundTrips({from,to,outFrom,outTo,inFrom,inTo,minN,maxN,currency,signal}){
    const p={departureAirportIataCode:from,outboundDepartureDateFrom:outFrom,outboundDepartureDateTo:outTo,
      inboundDepartureDateFrom:inFrom,inboundDepartureDateTo:inTo,durationFrom:minN||1,durationTo:maxN||30,currency,market:'en-gb',adultPaxCount:1};
    if(to) p.arrivalAirportIataCode=to;
    const d=await this.get('/roundTripFares',p,signal);
    return (d.fares||[]).map(f=>({origin:from,dest:f.outbound.arrivalAirport.iataCode,destCity:f.outbound.arrivalAirport.city.name,
      country:f.outbound.arrivalAirport.countryName,outDep:f.outbound.departureDate,outArr:f.outbound.arrivalDate,
      inDep:f.inbound.departureDate,inArr:f.inbound.arrivalDate,pp:f.summary.price.value,cur:f.summary.price.currencyCode,
      outFlight:f.outbound.flightNumber,inFlight:f.inbound.flightNumber}));
  },
  async oneWays({from,to,outFrom,outTo,currency,signal}){
    const p={departureAirportIataCode:from,outboundDepartureDateFrom:outFrom,outboundDepartureDateTo:outTo,currency,market:'en-gb'};
    if(to) p.arrivalAirportIataCode=to;
    const d=await this.get('/oneWayFares',p,signal);
    return (d.fares||[]).map(f=>({origin:from,dest:f.outbound.arrivalAirport.iataCode,destCity:f.outbound.arrivalAirport.city.name,
      country:f.outbound.arrivalAirport.countryName,outDep:f.outbound.departureDate,outArr:f.outbound.arrivalDate,
      pp:f.outbound.price.value,cur:f.outbound.price.currencyCode,outFlight:f.outbound.flightNumber}));
  },
  /* {YYYY-MM-DD: {price,cur,dep}} for each day in the given months */
  _pd:new Map(),   // cache: one request per route+month+currency, kept 10 minutes (a tab or the MCP server lives for hours)
  PD_MS:10*60e3,
  async perDay(from,to,months,currency,signal){
    NET.check(signal);
    const out={};
    await Promise.all(months.map(async m=>{
      const k=`${from}-${to}-${m.slice(0,7)}-${currency}`;
      const hit=this._pd.get(k);
      if(!hit||Date.now()-hit.t>this.PD_MS) this._pd.set(k,{t:Date.now(),p:(async()=>{ const r={};
        try{ const d=await this.get(`/oneWayFares/${from}/${to}/cheapestPerDay`,{outboundMonthOfDate:m.slice(0,7)+'-01',currency});
          (d.outbound&&d.outbound.fares||[]).forEach(f=>{ if(f.price&&!f.unavailable&&!f.soldOut) r[f.day]={price:f.price.value,cur:f.price.currencyCode,dep:f.departureDate,arr:f.arrivalDate}; });
        }catch(e){ this._pd.delete(k); r[NET.FAILED]=true; } return r; })()});
      Object.assign(out,await this._pd.get(k).p);
    }));
    NET.check(signal);
    return out;
  },
  /* airports with direct Ryanair flights to `to` (an airport, or "C:XX" = its 8 biggest airports) in the window.
     Routes run both ways, so the airport's own route map tells us where flights come from. */
  async sourcesTo(to,outFrom,latest,currency,signal){
    const targets=H.isCountry(to)?AP.inCountry(to.slice(2),8).map(a=>a.code):[to];
    const nets=await Promise.all(targets.map(c=>this.oneWays({from:c,outFrom,outTo:latest,currency,signal}).catch(()=>[])));
    NET.check(signal);
    return [...new Set(nets.flat().map(d=>d.dest))].filter(c=>!targets.includes(c)).slice(0,60);
  },
  bookUrl(o){
    const p=new URLSearchParams({adults:o.adults,teens:0,children:o.children||0,infants:0,dateOut:o.dep,dateIn:o.ret||'',isConnectedFlight:false,
      isReturn:!!o.ret,discount:0,originIata:o.from,destinationIata:o.to,tpAdults:o.adults,tpTeens:0,tpChildren:o.children||0,tpInfants:0,
      tpStartDate:o.dep,tpEndDate:o.ret||'',tpOriginIata:o.from,tpDestinationIata:o.to});
    return 'https://www.ryanair.com/gb/en/trip/flights/select?'+p;
  },
};

/* "explore everywhere" pages on other sites for a date window */
const EXPLORE_SITES = [
  { name:'Skyscanner Everywhere', color:'#0770e3', ab:'S', url(o){ const y=s=>s.slice(2).replace(/-/g,'');
      return `https://www.skyscanner.net/transport/flights-from/${o.from.toLowerCase()}/${y(o.dep)}/${o.ret?y(o.ret)+'/':''}?adultsv2=${o.adults}&rtn=${o.ret?1:0}`; } },
  { name:'Google Flights Explore', color:'#4285f4', ab:'G', url(o){
      return `https://www.google.com/travel/explore?q=${encodeURIComponent(`flights from ${o.from} on ${o.dep}${o.ret?' returning '+o.ret:''}`)}`; } },
  { name:'Kayak Explore', color:'#ff690f', ab:'K', url(o){
      return `https://www.kayak.com/explore/${o.from}-anywhere/${o.dep.replace(/-/g,'')}${o.ret?','+o.ret.replace(/-/g,''):''}`; } },
  { name:'Kiwi.com Anywhere', color:'#00a991', ab:'Ki', url(o){
      const a=AP.byCode(o.from), slug=s=>AP.norm(s).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
      const place=a?`${slug(a.city||a.name)}-${slug(a.country)}`:o.from.toLowerCase();
      return `https://www.kiwi.com/en/search/results/${place}/anywhere/${o.dep}/${o.ret||'no-return'}`; } },
  { name:'Wizz Air map', color:'#c6007e', ab:'W', url(o){ return `https://www.wizzair.com/en-gb/flights/fare-finder`; } },
];

/* ---------- deep-link builders ---------- */
const FLIGHT_SITES = [
  { name:'Google Flights', color:'#4285f4', ab:'G', url(o){
      const q = o.ret ? `Flights from ${o.from} to ${o.to} on ${o.dep} through ${o.ret}` : `One way flights from ${o.from} to ${o.to} on ${o.dep}`;
      return `https://www.google.com/travel/flights?q=${encodeURIComponent(q+` for ${o.adults} adults`+(o.children?` and ${o.children} children`:'')+(o.cabin!=='economy'?` ${o.cabin.replace('_',' ')} class`:'')+(o.airline?` on ${o.airline}`:''))}`; } },
  { name:'Skyscanner', color:'#0770e3', ab:'S', url(o){
      const y=s=>s.slice(2).replace(/-/g,'');
      const cab={economy:'economy',premium_economy:'premiumeconomy',business:'business',first:'first'}[o.cabin];
      return `https://www.skyscanner.net/transport/flights/${o.from.toLowerCase()}/${o.to.toLowerCase()}/${y(o.dep)}/${o.ret?y(o.ret)+'/':''}?adultsv2=${o.adults}${o.children?'&childrenv2='+Array(o.children).fill(8).join('|'):''}&cabinclass=${cab}&rtn=${o.ret?1:0}`; } },
  { name:'Kayak', color:'#ff690f', ab:'K', url(o){ return kayakish('https://www.kayak.com/flights',o); } },
  { name:'Momondo', color:'#7b2a90', ab:'M', url(o){ return kayakish('https://www.momondo.com/flight-search',o); } },
  { name:'Cheapflights', color:'#1a73a8', ab:'C', url(o){ return kayakish('https://www.cheapflights.com/flight-search',o); } },
  { name:'Kiwi.com', color:'#00a991', ab:'Ki', url(o){
      const d=s=>s.split('-').reverse().join('-');
      return `https://www.kiwi.com/deep?from=${o.from}&to=${o.to}&departure=${d(o.dep)}${o.ret?'&return='+d(o.ret):'&return=no-return'}&adults=${o.adults}&children=${o.children}`; } },
  { name:'Expedia', color:'#191e3b', ab:'E', url(o){
      const d=s=>{const [y,m,dd]=s.split('-');return `${m}/${dd}/${y}`;};
      let u=`https://www.expedia.com/Flights-Search?trip=${o.ret?'roundtrip':'oneway'}&leg1=from:${o.from},to:${o.to},departure:${d(o.dep)}TANYT`;
      if(o.ret) u+=`&leg2=from:${o.to},to:${o.from},departure:${d(o.ret)}TANYT`;
      const cab={economy:'coach',premium_economy:'premium',business:'business',first:'first'}[o.cabin];
      return u+`&passengers=adults:${o.adults},children:${o.children}&options=cabinclass:${cab}&mode=search`; } },
  { name:'Trip.com', color:'#287dfa', ab:'T', url(o){
      const cab={economy:'y',premium_economy:'s',business:'c',first:'f'}[o.cabin];
      return `https://www.trip.com/flights/showfarefirst?dcity=${o.from.toLowerCase()}&acity=${o.to.toLowerCase()}&ddate=${o.dep}${o.ret?'&rdate='+o.ret+'&triptype=rt':'&triptype=ow'}&class=${cab}&quantity=${o.adults}&searchboxarg=t`; } },
  /* no public fare API for these two: Google Flights showing only their flights */
  { name:'Iberia', color:'#d7192d', ab:'IB', url(o){ return FLIGHT_SITES[0].url({...o,airline:'Iberia'}); } },
  { name:'Air Europa', color:'#0a2d6e', ab:'UX', url(o){ return FLIGHT_SITES[0].url({...o,airline:'Air Europa'}); } },
];
function kayakish(base,o){
  const cab={economy:'',premium_economy:'/premium',business:'/business',first:'/first'}[o.cabin];
  const pax=`${o.adults}adults`+(o.children?`/children-${Array(o.children).fill('11').join('-')}`:'');
  return `${base}/${o.from}-${o.to}/${o.dep}${o.ret?'/'+o.ret:''}${cab}/${pax}?sort=price_a`;
}

/* o.named: o.city is one place's name, so no sorting by price (cheaper other places would come first) */
const HOTEL_SITES = [
  { name:'Booking.com', color:'#003580', ab:'B', url(o){
      let u=`https://www.booking.com/searchresults.html?ss=${encodeURIComponent(o.city)}&checkin=${o.ci}&checkout=${o.co}&group_adults=${o.adults}&group_children=${o.children}&no_rooms=${o.rooms}${o.named?'':'&order=price'}`;
      if(o.stars) u+=`&nflt=${encodeURIComponent(o.stars.split(',').map(s=>'class='+s).join(';'))}`;
      return u; } },
  { name:'Google Hotels', color:'#34a853', ab:'G', url(o){
      return `https://www.google.com/travel/search?q=${encodeURIComponent(`hotels in ${o.city} ${o.ci} to ${o.co} ${o.adults} adults`)}`; } },
  { name:'Airbnb', color:'#ff385c', ab:'A', url(o){
      return `https://www.airbnb.com/s/${encodeURIComponent(o.city)}/homes?checkin=${o.ci}&checkout=${o.co}&adults=${o.adults}&children=${o.children}`; } },
  { name:'Hotels.com', color:'#d32f2f', ab:'H', url(o){
      return `https://www.hotels.com/Hotel-Search?destination=${encodeURIComponent(o.city)}&startDate=${o.ci}&endDate=${o.co}&adults=${o.adults}&rooms=${o.rooms}${o.named?'':'&sort=PRICE_LOW_TO_HIGH'}`; } },
  { name:'Expedia', color:'#191e3b', ab:'E', url(o){
      return `https://www.expedia.com/Hotel-Search?destination=${encodeURIComponent(o.city)}&startDate=${o.ci}&endDate=${o.co}&adults=${o.adults}&rooms=${o.rooms}${o.named?'':'&sort=PRICE_LOW_TO_HIGH'}`; } },
  { name:'Agoda', color:'#5c2d91', ab:'Ag', url(o){
      const los=H.diff(H.parse(o.ci),H.parse(o.co));
      return `https://www.agoda.com/search?textToSearch=${encodeURIComponent(o.city)}&checkIn=${o.ci}&los=${los}&rooms=${o.rooms}&adults=${o.adults}&children=${o.children}${o.named?'':'&sort=priceLowToHigh'}`; } },
  { name:'Kayak Hotels', color:'#ff690f', ab:'K', url(o){
      return `https://www.kayak.com/hotels/${encodeURIComponent(o.city)}/${o.ci}/${o.co}/${o.adults}adults${o.rooms>1?'/'+o.rooms+'rooms':''}?sort=price_a`; } },
];

function siteButtons(sites,o){
  return sites.map(s=>`<a class="site" href="${H.esc(s.url(o))}" target="_blank" rel="noopener">
      <span class="dot" style="background:${s.color}">${s.ab}</span><span>${s.name}<small>Open search ↗</small></span></a>`).join('');
}
function openAll(sites,o){
  if(H.openLinks(sites.map(s=>s.url(o)))) H.toast('Your browser blocked some tabs — allow pop-ups for this page');
}

/* ---------- 🔗 Share: a ready message (Turkish) for WhatsApp or the clipboard ----------
   It carries the booking links, not a link to this site: on the home server that address opens only at home.
   A small menu: WhatsApp, Copy, and the phone's own share sheet where the browser has one (it needs https). */
const SHARE={
  CITY:{Nuremberg:'Nürnberg',Munich:'Münih',Cologne:'Köln',Vienna:'Viyana',Zurich:'Zürih',Geneva:'Cenevre',London:'Londra',Lisbon:'Lizbon',Copenhagen:'Kopenhag',
    Brussels:'Brüksel',Rome:'Roma',Milan:'Milano',Venice:'Venedik',Florence:'Floransa',Naples:'Napoli',Turin:'Torino',Athens:'Atina',Thessaloniki:'Selanik',
    Rhodes:'Rodos',Corfu:'Korfu',Warsaw:'Varşova',Prague:'Prag',Belgrade:'Belgrad',Bucharest:'Bükreş',Budapest:'Budapeşte',Sofia:'Sofya',Seville:'Sevilla',
    Marseille:'Marsilya',Stockholm:'Stokholm',Cairo:'Kahire',Tirana:'Tiran',Sarajevo:'Saraybosna',Skopje:'Üsküp',Marrakesh:'Marakeş',Larnaca:'Larnaka'},
  city(code){ const c=H.cityOf(code); return this.CITY[c]||c; },
  flag(code){ const a=AP.byCode(code), cc=a&&a.cc; return /^[A-Z]{2}$/.test(cc||'')?' '+String.fromCodePoint(...[...cc].map(x=>127397+x.charCodeAt(0))):''; },
  /* "12–19 Haziran", "28 Haziran – 3 Temmuz"; the year only when it is not this year */
  dates(a,b,year=new Date().getFullYear()){
    const A=H.parse(a), B=b&&b!==a?H.parse(b):null, ya=A.getFullYear(), yb=(B||A).getFullYear();
    const f=(d,y)=>d.toLocaleDateString('tr-TR',{day:'numeric',month:'long'})+(y?' '+d.getFullYear():'');
    if(!B) return f(A,ya!==year);
    if(ya!==yb) return f(A,true)+' – '+f(B,true);
    return (A.getMonth()===B.getMonth()?A.getDate()+'–':f(A)+' – ')+f(B,yb!==year);
  },
  money(n,cur){ return Math.round(n).toLocaleString('tr-TR')+' '+({EUR:'€',TRY:'₺',USD:'$',GBP:'£'}[cur]||cur||'€'); },
  ok:u=>/^https?:\/\//i.test(u||''),
  line(...parts){ return parts.filter(Boolean).join(' · '); },
  flight(d,year){
    return [`✈️ ${this.city(d.from)} → ${this.city(d.to)}${this.flag(d.to)}`,
      this.line(this.dates(d.dep,d.ret,year),d.ret?H.diff(H.parse(d.dep),H.parse(d.ret))+' gece':'tek yön',d.pp>0&&'kişi başı '+this.money(d.pp,d.cur)),
      this.ok(d.url)&&'Rezervasyon: '+d.url].filter(Boolean).join('\n');
  },
  /* a multi-city trip: legs = [{from,to,dep,url}] */
  trip(t,year){
    const L=t.legs, day=l=>String(l.dep).slice(0,10), end=L[L.length-1];
    let head=this.city(L[0].from);   // a gap between two flights (my flights: Rome, then Milan) is a train or a bus
    L.forEach((l,i)=>{ if(i&&l.from!==L[i-1].to) head+=' 🚆 '+this.city(l.from)+this.flag(l.from); head+=' → '+this.city(l.to)+(i===L.length-1&&l.to===L[0].from?'':this.flag(l.to)); });
    return [`✈️ ${head}`,
      this.line(this.dates(day(L[0]),day(end),year),t.nights>0&&t.nights+' gece',t.pp>0&&'kişi başı '+this.money(t.pp,t.cur)),
      ...L.map(l=>`• ${this.dates(day(l),null,+day(l).slice(0,4))} · ${this.city(l.from)} → ${this.city(l.to)}${this.ok(l.url)?': '+l.url:''}`)].join('\n');
  },
  /* the stay planner's plan; total = everything for everyone, in P.cur */
  plan(P,total,year){
    const C=P.cities, pax=(P.adults||1)+(P.children||0), open=C.some((_,i)=>!P.picks[i]);
    return [`🧳 ${C.map(c=>this.city(c.code)+this.flag(c.code)).join(' → ')}`,
      this.line(this.dates(C[0].ci,C[C.length-1].co,year),C.reduce((s,c)=>s+c.nights,0)+' gece',pax+' kişi'),
      ...(P.flights||[]).map(f=>`✈️ ${this.city(f.from)} → ${this.city(f.to)} · ${this.dates(f.dep,f.ret,year)}${this.ok(f.url)?': '+f.url:''}`),
      ...C.map((c,i)=>{ const p=P.picks[i], at=`${this.city(c.code)}, ${c.nights} gece`;
        return !p?`🏨 ${at}: henüz seçilmedi`:!p.total&&!p.link?`🏨 ${at}: rezervasyon gerekmiyor`:`🏨 ${p.name} (${at})${this.ok(p.link)?': '+p.link:''}`; }),
      total>0&&`💶 ${open?'Şu ana kadar':'Toplam'}: ${this.money(total,P.cur)}${pax>1?` · kişi başı ${this.money(total/pax,P.cur)}`:''}`].filter(Boolean).join('\n');
  },
  /* not wa.me: its redirect turns every emoji into � */
  wa(text){ return 'https://api.whatsapp.com/send?text='+encodeURIComponent(text); },
  /* the button; a click anywhere on the page with data-share opens the menu, so redrawn cards need no wiring.
     cal (optional, see CAL): the trip's flights and stays, so the menu can also add it to a calendar */
  btn(text,label,cal){ const c=cal&&cal.events&&cal.events.length?` data-cal="${H.esc(JSON.stringify(cal))}"`:'';
    return `<button type="button" class="btn ghost sm${label?'':' share'}" data-share="${H.esc(text)}"${c} title="${c?'Share, or add to your calendar':'Share on WhatsApp or copy'}" aria-haspopup="true"${label?'':' aria-label="Share"'}>🔗${label?' '+H.esc(label):''}</button>`; },
  async copy(text){
    try{ await navigator.clipboard.writeText(text); return true; }catch(e){}      // needs https or localhost
    const t=document.createElement('textarea'); t.value=text; t.readOnly=true; t.style.cssText='position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.appendChild(t); t.select(); let ok=false; try{ ok=document.execCommand('copy'); }catch(e){} t.remove(); return ok;
  },
  _pop:null,_by:null,
  close(){ if(!this._pop) return false; this._pop.remove(); this._by.removeAttribute('aria-expanded'); this._pop=this._by=null; return true; },
  /* drawn on the body, above every card and the menu bar; under the button, or over it when there is no room below */
  open(b){
    const text=b.dataset.share, p=document.createElement('div'); p.className='share-pop';
    const sheet=typeof navigator.share==='function'&&self===top;   // Streamlit's frame does not allow the sheet
    let cal=null; try{ cal=b.dataset.cal?JSON.parse(b.dataset.cal):null; }catch(e){}
    p.innerHTML=`<a href="${H.esc(this.wa(text))}" target="_blank" rel="noopener">💬 WhatsApp</a><button type="button" data-k="copy">📋 Copy</button>`+
      (sheet?'<button type="button" data-k="more">📤 More apps</button>':'')+
      (cal?`<button type="button" data-k="ics">📅 Add to calendar</button><a data-k="gcal" href="${H.esc(CAL.google(cal))}" target="_blank" rel="noopener">📅 Google Calendar</a>`:'');
    document.body.appendChild(p); this._pop=p; this._by=b; b.setAttribute('aria-expanded','true');
    const r=b.getBoundingClientRect(), w=p.offsetWidth, h=p.offsetHeight, vw=document.documentElement.clientWidth;
    p.style.left=Math.max(8,Math.min(r.right-w,vw-w-8))+scrollX+'px';
    p.style.top=(r.bottom+6+h>innerHeight-8&&r.top-6-h>8?r.top-6-h:r.bottom+6)+scrollY+'px';
    p.querySelector('a').onclick=()=>setTimeout(()=>this.close());
    const copy=async()=>{ const ok=await this.copy(text); this.close(); if(b.isConnected) b.focus(); H.toast(ok?'Copied. Paste it anywhere 📋':'Could not copy. Use WhatsApp instead'); };
    const cp=p.querySelector('[data-k="copy"]'), more=p.querySelector('[data-k="more"]'), ics=p.querySelector('[data-k="ics"]'), g=p.querySelector('[data-k="gcal"]');
    cp.onclick=copy;
    // the .ics file opens in the phone's or computer's calendar app (Apple, Outlook, Google)
    if(ics) ics.onclick=()=>{ this.close(); if(b.isConnected) b.focus();
      try{ CAL.file(cal); H.toast('Calendar file saved. Open it to add the trip 📅'); }catch(e){ H.toast('Could not make the calendar file. Try Google Calendar'); } };
    if(g) g.onclick=()=>setTimeout(()=>this.close());
    // when the sheet fails, copy instead; a cancelled sheet does nothing
    if(more) more.onclick=()=>{ this.close(); navigator.share({text}).catch(e=>{ if(e.name!=='AbortError') copy(); }); };
    p.querySelector('a').focus({preventScroll:true});
  },
};
/* ---------- Add to calendar: a trip as an .ics file (Apple, Outlook, Google) or a Google Calendar link ----------
   cal = {title, events:[{kind:'flight',from,to,dep,arr,airline,flight,url} | {kind:'stay',code,city,name,ci,co,url} | {kind:'off',name,note,ci,co}]}
   (off: days off work, ci to co both included, as all-day events)
   dep/arr: the airports' own local times ('2027-01-02T10:00:00'), or only a date. The text is Turkish, like the share messages. */
const CAL = {
  /* one time zone per country, islands by where the airport is. Countries with several zones (the US, Russia…) are left out:
     their flights keep the local clock time ("floating"), which is right once you are there */
  TZ:{AD:'Europe/Andorra',AL:'Europe/Tirane',AM:'Asia/Yerevan',AT:'Europe/Vienna',AZ:'Asia/Baku',BA:'Europe/Sarajevo',BE:'Europe/Brussels',BG:'Europe/Sofia',
    BY:'Europe/Minsk',CH:'Europe/Zurich',CY:'Asia/Nicosia',CZ:'Europe/Prague',DE:'Europe/Berlin',DK:'Europe/Copenhagen',EE:'Europe/Tallinn',ES:'Europe/Madrid',
    FI:'Europe/Helsinki',FO:'Atlantic/Faroe',FR:'Europe/Paris',GB:'Europe/London',GE:'Asia/Tbilisi',GG:'Europe/Guernsey',GI:'Europe/Gibraltar',GR:'Europe/Athens',
    HR:'Europe/Zagreb',HU:'Europe/Budapest',IE:'Europe/Dublin',IM:'Europe/Isle_of_Man',IS:'Atlantic/Reykjavik',IT:'Europe/Rome',JE:'Europe/Jersey',
    LT:'Europe/Vilnius',LU:'Europe/Luxembourg',LV:'Europe/Riga',MC:'Europe/Monaco',MD:'Europe/Chisinau',ME:'Europe/Podgorica',MK:'Europe/Skopje',MT:'Europe/Malta',
    NL:'Europe/Amsterdam',NO:'Europe/Oslo',PL:'Europe/Warsaw',PT:'Europe/Lisbon',RO:'Europe/Bucharest',RS:'Europe/Belgrade',SE:'Europe/Stockholm',SI:'Europe/Ljubljana',
    SK:'Europe/Bratislava',TR:'Europe/Istanbul',UA:'Europe/Kiev',XK:'Europe/Belgrade',
    MA:'Africa/Casablanca',DZ:'Africa/Algiers',TN:'Africa/Tunis',LY:'Africa/Tripoli',EG:'Africa/Cairo',IL:'Asia/Jerusalem',JO:'Asia/Amman',LB:'Asia/Beirut',
    IQ:'Asia/Baghdad',IR:'Asia/Tehran',SA:'Asia/Riyadh',AE:'Asia/Dubai',QA:'Asia/Qatar',BH:'Asia/Bahrain',KW:'Asia/Kuwait',OM:'Asia/Muscat',
    UZ:'Asia/Tashkent',IN:'Asia/Kolkata',PK:'Asia/Karachi',LK:'Asia/Colombo',MV:'Indian/Maldives',TH:'Asia/Bangkok',SG:'Asia/Singapore',MY:'Asia/Kuala_Lumpur',
    VN:'Asia/Ho_Chi_Minh',PH:'Asia/Manila',JP:'Asia/Tokyo',KR:'Asia/Seoul',CN:'Asia/Shanghai',HK:'Asia/Hong_Kong',TW:'Asia/Taipei',
    KG:'Asia/Bishkek',TJ:'Asia/Dushanbe',TM:'Asia/Ashgabat',SY:'Asia/Damascus',BD:'Asia/Dhaka',NP:'Asia/Kathmandu',CI:'Africa/Abidjan',
    CV:'Atlantic/Cape_Verde',SN:'Africa/Dakar',GM:'Africa/Banjul',KE:'Africa/Nairobi',TZ:'Africa/Dar_es_Salaam',ET:'Africa/Addis_Ababa',ZA:'Africa/Johannesburg',
    MU:'Indian/Mauritius',SC:'Indian/Mahe',NG:'Africa/Lagos',GH:'Africa/Accra',CU:'America/Havana',DO:'America/Santo_Domingo',JM:'America/Jamaica'},
  tz(code){
    const a=AP.byCode(code); if(!a) return null;
    if(a.cc==='ES'&&a.lon<-12) return 'Atlantic/Canary';
    if(a.cc==='PT'&&a.lon<-20) return 'Atlantic/Azores';
    if(a.cc==='PT'&&a.lon<-14) return 'Atlantic/Madeira';
    return this.TZ[a.cc]||null;
  },
  parts(s){ const m=String(s||'').match(/^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?/);
    return m&&{y:+m[1],mo:+m[2],d:+m[3],timed:m[4]!=null,h:+(m[4]||0),mi:+(m[5]||0),s:+(m[6]||0)}; },
  _f:new Map(),
  /* minutes the zone is ahead of UTC at that moment */
  offset(tz,ms){
    let f=this._f.get(tz);
    if(!f) this._f.set(tz,f=new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}));
    const p={}; f.formatToParts(new Date(ms)).forEach(x=>{ p[x.type]=x.value; });
    return Date.UTC(+p.year,p.month-1,+p.day,+p.hour%24,+p.minute,+p.second)-ms;
  },
  stamp:ms=>new Date(ms).toISOString().replace(/\.\d+/,'').replace(/[-:]/g,''),    // 20270102T090000Z
  /* a local time in that zone → UTC */
  utc(local,tz){
    const p=this.parts(local), wall=Date.UTC(p.y,p.mo-1,p.d,p.h,p.mi,p.s);
    let t=wall-this.offset(tz,wall); t=wall-this.offset(tz,t);           // twice: right next to a clock change too
    return this.stamp(t);
  },
  floating(local){ const p=this.parts(local), z=n=>String(n).padStart(2,'0'); return `${p.y}${z(p.mo)}${z(p.d)}T${z(p.h)}${z(p.mi)}${z(p.s)}`; },
  at(local,code){ const tz=this.tz(code); return tz?this.utc(local,tz):this.floating(local); },
  date:s=>String(s).slice(0,10).replace(/-/g,''),
  after:s=>H.fmt(H.add(H.parse(String(s).slice(0,10)),1)).replace(/-/g,''),
  plus2h(local){ const p=this.parts(local), d=new Date(Date.UTC(p.y,p.mo-1,p.d,p.h+2,p.mi,p.s)); return d.toISOString().slice(0,19); },
  esc:s=>String(s??'').replace(/\\/g,'\\\\').replace(/[,;]/g,m=>'\\'+m).replace(/\r?\n/g,'\\n'),
  /* RFC 5545: at most 75 bytes a line, a longer one goes on in lines that start with a space */
  fold(line){
    const out=[]; let cur='', n=0;
    for(const ch of line){ const c=ch.codePointAt(0), b=c<0x80?1:c<0x800?2:c<0x10000?3:4;
      if(n+b>(out.length?74:75)){ out.push(cur); cur=''; n=0; } cur+=ch; n+=b; }
    out.push(cur); return out.join('\r\n ');
  },
  uid(e){ let h=0; for(const ch of JSON.stringify([e.kind,e.from,e.to,e.dep,e.city,e.ci,e.co])) h=(h*31+ch.charCodeAt(0))>>>0; return h.toString(36)+'@heybe'; },
  hm:s=>String(s).slice(11,16),
  nice:s=>H.parse(String(s).slice(0,10)).toLocaleDateString('tr-TR',{day:'numeric',month:'long'}),
  city(e){ return e.code?SHARE.city(e.code):e.city||''; },
  title(e){ if(e.kind==='off') return '🏖️ '+(e.name||'Tatil'); return e.kind==='stay'?`🏨 ${e.name||'Konaklama'} · ${this.city(e)}`:`✈️ ${SHARE.city(e.from)} → ${SHARE.city(e.to)}${e.flight?' · '+e.flight:''}`; },
  detail(e){
    if(e.kind==='off') return `🏖️ ${this.nice(e.ci)} – ${this.nice(e.co)} · ${e.name||'Tatil'}${e.note?'\n'+e.note:''}`;
    if(e.kind==='stay') return `🏨 ${this.nice(e.ci)} – ${this.nice(e.co)} · ${e.name?e.name+', ':''}${this.city(e)}`;
    const t=this.parts(e.dep).timed?`, ${this.hm(e.dep)}${e.arr?' → '+this.hm(e.arr):''}`:'';
    return `✈️ ${this.nice(e.dep)}${t} · ${SHARE.city(e.from)} → ${SHARE.city(e.to)}${e.flight?' · '+e.flight:''}`;
  },
  /* the whole trip, first day to last */
  span(cal){ const d=cal.events.flatMap(e=>e.kind==='stay'||e.kind==='off'?[e.ci,e.co]:[e.dep,e.arr]).filter(Boolean).map(s=>String(s).slice(0,10)).sort(); return [d[0],d[d.length-1]]; },
  ics(cal,now=this.stamp(Date.now())){
    const L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Heybe//Trip//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:'+this.esc(cal.title)];
    const add=(e,start,end,summary,desc,where)=>{ L.push('BEGIN:VEVENT','UID:'+this.uid(e),'DTSTAMP:'+now,start,end,'SUMMARY:'+this.esc(summary));
      if(where) L.push('LOCATION:'+this.esc(where));
      if(desc) L.push('DESCRIPTION:'+this.esc(desc));
      if(e.url&&/^https?:\/\//.test(e.url)) L.push('URL:'+e.url);
      L.push('END:VEVENT'); };
    const fl=cal.events.filter(e=>e.kind==='flight');
    cal.events.forEach(e=>{
      if(e.kind==='off') return add(e,'DTSTART;VALUE=DATE:'+this.date(e.ci),'DTEND;VALUE=DATE:'+this.after(e.co),this.title(e),[e.note,'Heybe ile planlandı'].filter(Boolean).join('\n'),'');
      if(e.kind==='stay') return add(e,'DTSTART;VALUE=DATE:'+this.date(e.ci),'DTEND;VALUE=DATE:'+this.date(e.co),this.title(e),[e.url&&'Rezervasyon: '+e.url,'Heybe ile planlandı'].filter(Boolean).join('\n'),this.city(e));
      const a=AP.byCode(e.from), timed=this.parts(e.dep).timed;
      const desc=[`${SHARE.city(e.from)} (${e.from})${timed?' '+this.hm(e.dep):''} → ${SHARE.city(e.to)} (${e.to})${e.arr?' '+this.hm(e.arr):''}, yerel saatle`+(timed&&!e.arr?' (varış saati bilinmiyor)':''),
        e.airline&&(AIRLINES[e.airline]||e.airline),e.url&&'Rezervasyon: '+e.url,'Heybe ile planlandı'].filter(Boolean).join('\n');
      if(!timed) return add(e,'DTSTART;VALUE=DATE:'+this.date(e.dep),'DTEND;VALUE=DATE:'+this.after(e.dep),this.title(e),desc,a&&`${a.name} (${e.from})`);
      // both ends in UTC when both airports have a zone; else both on the local clock (RFC 5545: never one of each), the end never before the start
      const zf=this.tz(e.from), zt=this.tz(e.to), arr=e.arr&&this.parts(e.arr).timed?e.arr:null;
      let s, t;
      if(zf&&(zt||!arr)){ s=this.utc(e.dep,zf); t=arr?this.utc(arr,zt):this.utc(this.plus2h(e.dep),zf); }
      else { s=this.floating(e.dep); t=this.floating(arr||this.plus2h(e.dep)); }
      if(t<=s) t=zf&&(zt||!arr)?this.utc(this.plus2h(e.dep),zf):this.floating(this.plus2h(e.dep));
      add(e,'DTSTART:'+s,'DTEND:'+t,this.title(e),desc,a&&`${a.name} (${e.from})`);
    });
    // flights only: one all-day event for the whole trip, so the days away show at a glance (its UID has the route: two trips on the same days are two events)
    if(fl.length>1&&!cal.events.some(e=>e.kind==='stay')){ const [s,t]=this.span(cal);
      if(s!==t) add({kind:'trip',from:fl[0].from,to:fl.map(f=>f.to+String(f.dep).slice(0,10)).join(),dep:s,co:t},'DTSTART;VALUE=DATE:'+this.date(s),'DTEND;VALUE=DATE:'+this.after(t),'🧳 '+cal.title,cal.events.map(e=>this.detail(e)).join('\n'),''); }
    L.push('END:VCALENDAR');
    return L.map(l=>this.fold(l)).join('\r\n')+'\r\n';
  },
  /* Google takes one event a link: the whole trip, every flight and stay in its details */
  google(cal){
    const [s,t]=this.span(cal);
    const q=new URLSearchParams({action:'TEMPLATE',text:cal.title,dates:this.date(s)+'/'+this.after(t),details:cal.events.map(e=>this.detail(e)).join('\n')+'\n\nHeybe ile planlandı'});
    return 'https://calendar.google.com/calendar/render?'+q.toString();
  },
  /* a cal from flights [{from,to,dep,arr,airline,flight,url}] and stays [{code,city,name,ci,co,url}], in time order; the title is the route.
     Empty fields are left out (the cal rides along in the page). null when there is nothing to add */
  make(flights=[],stays=[]){
    const pick=(o,keys)=>{ const r={}; keys.forEach(k=>{ if(o[k]!=null&&o[k]!=='') r[k]=o[k]; }); return r; };
    const F=flights.filter(f=>f&&f.from&&f.to&&this.parts(f.dep)).map(f=>({kind:'flight',...pick(f,['from','to','dep','arr','airline','flight','url'])}));
    const S=stays.filter(s=>s&&(s.code||s.city)&&this.parts(s.ci)&&this.parts(s.co)&&s.co>s.ci).map(s=>({kind:'stay',...pick(s,['code','city','name','ci','co','url'])}));
    if(!F.length&&!S.length) return null;
    const key=e=>e.kind==='stay'?e.ci+'T99':String(e.dep);
    F.sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
    let title=F.length?SHARE.city(F[0].from):S.map(s=>this.city(s)).join(' → ');
    F.forEach((f,i)=>{ if(i&&f.from!==F[i-1].to) title+=' 🚆 '+SHARE.city(f.from); title+=' → '+SHARE.city(f.to); });
    return {title,events:[...F,...S].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0)};
  },
  fileName(cal){
    const f=cal.events.find(e=>e.kind==='flight'), s=cal.events.find(e=>e.kind==='stay'), o=cal.events.find(e=>e.kind==='off');
    const n=f?`${f.from}-${f.to}-${String(f.dep).slice(0,10)}`:s?`${s.city}-${s.ci}`:o?`off-${o.ci}`:'trip';
    return 'heybe-'+n.replace(/[^\w-]+/g,'_')+'.ics';
  },
  /* the file: the phone or computer opens it with its calendar app */
  file(cal){
    const u=URL.createObjectURL(new Blob([this.ics(cal)],{type:'text/calendar;charset=utf-8'})), a=document.createElement('a');
    a.href=u; a.download=this.fileName(cal); a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(u),60e3);
  },
};
document.addEventListener('click',e=>{
  if(!e.target.closest||e.target.closest('.share-pop')) return;
  const b=e.target.closest('[data-share]'), same=b&&b===SHARE._by;
  SHARE.close(); if(b&&!same) SHARE.open(b);
});
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ const b=SHARE._by; if(SHARE.close()&&b.isConnected) b.focus(); } });
if(typeof addEventListener==='function') addEventListener('resize',()=>SHARE.close());

/* ---------- shared chrome ---------- */
function decorateHero(){
  const page=document.body.dataset.page;
  document.querySelectorAll('.nav a.link').forEach(a=>{ if(a.dataset.page===page){ a.classList.add('active'); a.setAttribute('aria-current','page'); } });
  themeButton();
  QUOTA.show(page);
  // the nav is clear glass over the hero and frosts once the hero has scrolled away under it
  const nav=document.querySelector('.nav'), hero=document.querySelector('.hero');
  if(nav){
    const set=()=>{ const edge=hero?hero.offsetHeight-nav.offsetHeight:0; nav.classList.toggle('scrolled',window.scrollY>edge-8); };
    window.addEventListener('scroll',set,{passive:true}); window.addEventListener('resize',set); set();
  }
}

/* Nav badge, far right: how much of this tab's API quota is used. Only SerpApi (live Google Flights,
   Google Hotels) is metered, per month; every other API the site uses is free and keyless. */
const QUOTA = {
  PAGES:{flights:'serp',hotels:'serp',bus:'free',train:'free',things:'free'},
  text(u){ return u?`Used: ${u.used} from ${u.limit}/Month`:'Unlimited'; },
  short(u){ return u?`${u.used}/${u.limit}`:'Unlimited'; },
  /* {used,limit}, null = unlimited (free API, or no key/server so SerpApi never runs), undefined = cannot tell */
  async usage(api){
    if(api!=='serp') return null;
    let r; try{ r=await NET.json('/serpapi/usage',{},8000); }catch(e){ return null; }
    const d=r.data||{};
    if(r.ok&&d.ok&&d.limit!=null) return {used:d.used!=null?d.used:d.limit-(d.left||0),limit:d.limit};
    return r.status===503?null:undefined;
  },
  async show(page){
    const api=this.PAGES[page], wrap=document.querySelector('.nav .wrap'); if(!api||!wrap) return;
    let el=wrap.querySelector('.quota');
    if(!el){ el=document.createElement('span'); el.className='quota hidden'; wrap.appendChild(el); }
    const u=await this.usage(api);
    if(u===undefined){ el.classList.add('hidden'); return; }
    el.innerHTML=`<span class="q-long">${this.text(u)}</span><span class="q-short">${this.short(u)}</span>`;
    el.title=api==='serp'?(u?'SerpApi searches used this month (live Google Flights and Google Hotels)':'Live search is off: only free APIs run here'):'This tab only uses free APIs';
    el.classList.remove('hidden');
  },
  refresh(){ return this.show(document.body.dataset.page); },
};

/* Light by default; the sun/moon button in the nav switches, and the choice is remembered.
   The switch cross-fades (View Transitions where supported) so the brightness never jumps. */
function themeButton(){
  const ul=document.querySelector('.nav ul'); if(!ul) return;
  const root=document.documentElement, meta=document.querySelector('meta[name=theme-color]');
  const li=document.createElement('li');
  li.innerHTML=`<button type="button" class="theme-btn">
    <svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>
    <svg class="moon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.4 14.6A8.5 8.5 0 0 1 9.4 3.6a8.5 8.5 0 1 0 11 11z"/></svg></button>`;
  ul.appendChild(li);
  const btn=li.firstElementChild;
  const label=()=>{ const dark=root.dataset.theme==='dark'; btn.setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode'); btn.title=btn.getAttribute('aria-label'); btn.setAttribute('aria-pressed',dark); };
  const apply=dark=>{
    if(dark) root.dataset.theme='dark'; else delete root.dataset.theme;
    if(meta) meta.content=dark?'#000000':'#f2f5f9';
    try{ localStorage.setItem('heybe.theme',dark?'dark':'light'); }catch(e){}
    label();
  };
  label();
  btn.onclick=()=>{
    const dark=root.dataset.theme!=='dark';
    const calm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(document.startViewTransition&&!calm) document.startViewTransition(()=>apply(dark)); else apply(dark);
  };
}

/* Segmented controls get one thumb that slides (spring easing in CSS) to whichever button is .on.
   Pages toggle .on themselves and some re-render their .seg, so a single observer keeps every thumb in place. */
function segThumbs(){
  if(typeof MutationObserver==='undefined') return;
  const place=seg=>{
    let th=seg.querySelector(':scope > .seg-thumb');
    const fresh=!th;
    if(fresh){ th=document.createElement('span'); th.className='seg-thumb'; th.setAttribute('aria-hidden','true'); seg.prepend(th); }
    const on=seg.querySelector(':scope > button.on'), vis=!!(on&&on.offsetWidth);
    // only touch the class when it changes, otherwise the observer below would loop
    if(seg.classList.contains('has-thumb')!==vis) seg.classList.toggle('has-thumb',vis);   // hidden seg: buttons keep their own .on look
    if(!vis){ th.style.opacity='0'; return; }
    if(fresh||th.style.opacity==='0') th.style.transition='none';      // first placement: no slide in from 0,0
    th.style.opacity='1';
    th.style.width=on.offsetWidth+'px'; th.style.height=on.offsetHeight+'px';
    th.style.transform=`translate(${on.offsetLeft}px,${on.offsetTop}px)`;
    if(th.style.transition){ void th.offsetWidth; th.style.transition=''; }
  };
  const all=()=>document.querySelectorAll('.seg').forEach(place);
  all();
  new MutationObserver(ms=>{
    const segs=new Set();
    ms.forEach(m=>{
      const t=m.target.nodeType===1?m.target:null; if(!t) return;
      const s=t.closest('.seg'); if(s) segs.add(s);
      t.querySelectorAll('.seg').forEach(x=>segs.add(x));                 // also catches a hidden parent being shown
    });
    segs.forEach(place);
  }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
  if(typeof ResizeObserver!=='undefined') new ResizeObserver(all).observe(document.body);
}
document.addEventListener('DOMContentLoaded',()=>{ decorateHero(); segThumbs(); document.querySelectorAll('input[data-ac]').forEach(attachAutocomplete); });

/* direct flights for multi-city, meet up and my flights, live: Ryanair, and every other airline from Kiwi.com, asked without
   the Ryanair group so the two never overlap. noRy ("Without Ryanair"): Kiwi only. Kiwi is asked in the currency Ryanair
   answers in (TRY: EUR), so a trip never adds up two currencies. */
const MLEGS = {
  /* the cheapest fare to every city in the window. Ryanair and Kiwi on the same day: the cheaper one, the other as .alt
     (so "Without Ryanair" can swap it without moving a date); on other days both stay, as two options */
  /* o.skipRy: Ryanair is not asked here (a city it does not fly from), but Kiwi keeps Ryanair's currency, unlike noRy.
     The list carries: partial (one source failed: not every city is in it), ryFailed, ryDests (Ryanair's cities, when it answered) */
  async oneWays(o){
    const askRy=!o.noRy&&!o.skipRy, errs=[], soft=(p,k)=>p.catch(e=>{ if(/cancelled/.test(e&&e.message)) throw e; errs.push([k,e]); return []; });
    const [ry,kw]=await Promise.all([
      askRy?soft(RYANAIR.oneWays(o),'ry'):[],
      soft(KIWI.cities({from:o.from,outFrom:o.outFrom,outTo:o.outTo,currency:o.noRy?o.currency:RYANAIR.cur(o.currency),direct:true,exclude:H.RY,signal:o.signal}),'kiwi')]);
    if(errs.length&&(!askRy||errs.length>1)) throw errs[0][1];   // every source asked failed: an error, not "no flights"
    const cheapest=(l,src)=>{ const m=new Map(); l.forEach(x=>{ const c=m.get(x.dest); if(!c||x.pp<c.pp) m.set(x.dest,x); }); return [...m.values()].map(x=>({...x,src,airline:src==='ryanair'?H.carrier(x.outFlight):x.airline})); };
    const best=new Map();
    [...cheapest(ry,'ryanair'),...cheapest(kw,'kiwi')].forEach(x=>H.keepBest(best,x.dest+'|'+String(x.outDep).slice(0,10),x));   // Ryanair first: it wins a tie
    const out=[...best.values()];
    out.partial=errs.length>0; out.ryFailed=errs.some(x=>x[0]==='ry'); if(askRy&&!out.ryFailed) out.ryDests=new Set(ry.map(x=>x.dest));
    return out;
  },
  /* {YYYY-MM-DD: fare} a→b. win = [first,last] day Kiwi is asked for (default: the months) */
  /* skipRy: Ryanair does not fly a→b, so it is not asked (Kiwi keeps Ryanair's currency) */
  async perDay(from,to,months,currency,signal,noRy,win,skipRy){
    const last=m=>{ const d=H.parse(m); return H.fmt(new Date(d.getFullYear(),d.getMonth()+1,0)); };
    const w=win||[months[0],last(months[months.length-1])];
    return FARES.perDay(from,to,months,currency,true,signal,{kiwi:w,exclude:H.RY,noRy,skipRy:!!skipRy,chunk:31});
  },
  /* a one-way fare as a day's fare (the last flight to Anywhere), with its destination */
  day:x=>({price:x.pp,cur:x.cur,dep:x.outDep,arr:x.outArr,flight:x.outFlight||null,airline:H.alOf(x),alName:x.alName||'',src:x.src||'ryanair',link:x.link||null,at:x.at||null,to:x.dest}),
  /* Kiwi's city list names no airline: for the legs of the first n trips, one search of that day names it and gives the booking link */
  async fill(its,signal,n=15){
    const todo=new Map();
    its.slice(0,n).forEach(it=>it.legs.forEach(l=>[l,l.alt].forEach(x=>{ if(!x||x.src!=='kiwi'||x.airline) return;
      const k=[x.from,x.to,String(x.dep).slice(0,10),x.cur||'EUR'].join('|'); if(!todo.has(k)) todo.set(k,[]); todo.get(k).push(x); })));
    await pool([...todo],4,async([k,ls])=>{ const [from,to,day,cur]=k.split('|');
      const t=await KIWI.trips({from,to,outFrom:day,outTo:day,currency:cur,direct:true,exclude:H.RY,limit:10,signal});
      // only the same flight: another one that day has its own time, price and link (no match: the leg books through Kiwi's search)
      ls.forEach(l=>{ const m=t.find(x=>x.outDep===l.dep); if(m) Object.assign(l,{airline:m.airline,alName:m.alName,flight:m.outFlight,link:m.link,at:m.at}); }); },signal);
  },
};

/* ---------- multi-city round trips: HOME → A (stay) → B (stay) → HOME, live fares from every airline ---------- */
/* run fn over items, n at a time; a failed item is skipped. With a signal: stop starting new items once it is aborted, then throw "cancelled" */
async function pool(items,n,fn,signal){ const q=[...items], out=[];
  await Promise.all(Array.from({length:n},async()=>{ while(q.length&&!(signal&&signal.aborted)){ const it=q.shift(); try{ out.push(await fn(it)); }catch(e){} } }));
  NET.check(signal); return out; }
const MULTI = {
  /* an itinerary leg from a one-way fare (MLEGS.oneWays), or from a day's fare (MLEGS.perDay; p.to, B = Anywhere, wins over b).
     Kiwi's booking link, airline name and currency come along; an airline Kiwi has not named yet stays null */
  leg(d){ return {from:d.origin,to:d.dest,city:d.destCity,country:d.country,dep:d.outDep,arr:d.outArr,price:d.pp,cur:d.cur,flight:d.outFlight||null,airline:H.alOf(d),
    alName:d.alName||'',src:d.src||'ryanair',link:d.link||null,at:d.at||null,alt:d.alt?MULTI.leg({...d.alt,alt:null}):null}; },
  legP(a,b,p){ const to=p.to||b; return {from:a,to,city:H.cityOf(to),country:'',dep:p.dep,arr:p.arr,price:p.price,cur:p.cur,flight:p.flight||p.outFlight||null,airline:H.alOf(p),
    alName:p.alName||'',src:p.src||'ryanair',link:p.link||null,at:p.at||null,alt:p.alt?MULTI.legP(a,b,{...p.alt,alt:null}):null}; },
  /* the fares of the n cheapest cities in a list (every fare of those cities: Ryanair and Kiwi can both fly there, on other days).
     Kiwi lists far more cities than Ryanair: every step keeps the cheapest, so the request count stays sane */
  cheapestCities(l,n,must=()=>false){ const best=new Map(); l.forEach(x=>{ const c=best.get(x.dest); if(c==null||x.pp<c) best.set(x.dest,x.pp); });
    const keep=new Set([...best].sort((a,b)=>a[1]-b[1]).slice(0,n).map(x=>x[0])); return l.filter(x=>keep.has(x.dest)||must(x.dest)); },   // must: a city the user has to visit always stays
  /* the flights on from every city of `fares` (win(fare) = [first,last] day or null): one request a city and window. Not one wider window
     for all of a city's fares: each source lists only the cheapest day per city of a window, which can fall outside a fare's own days.
     ask(city,[first,last]) makes the request. [{a: fare, opts: flights on}] */
  async onward(fares,win,ask,signal){
    const by=new Map(); fares.forEach(a=>{ const w=win(a); if(!w) return; const k=a.dest+'|'+w.join(), c=by.get(k)||[]; c.push([a,w]); by.set(k,c); });
    const got={}; await pool([...by],6,async([k,l])=>{ got[k]=await ask(l[0][0].dest,l[0][1]); },signal);
    return [...by].flatMap(([k,l])=>l.map(([a])=>({a,opts:got[k]||[]})));
  },
  /* the airports Ryanair flies to, as far as this search has seen (every flight list out of a city asks Ryanair too, and the end
     airport's list names the cities Ryanair flies home from). Daily fares home from a city it never named (an easyJet or Wizz
     city) do not ask Ryanair; after a failed Ryanair answer, every city is asked */
  ryTrack(){ const seen=new Set(); let unknown=false;
    return { add(r){ if(r&&r.ryFailed) unknown=true; else if(r&&r.ryDests) r.ryDests.forEach(c=>seen.add(c)); return r; },
      skip(c){ return !unknown&&!seen.has(c); } }; },
  /* START → stop(s) → END, every leg a direct flight (any airline), live fares.
     opts: {from, to (end airport, default = from), stops (1, 2 or 3, default 2), outFrom, outTo, latest, minN, maxN, currency, must}
     dates YYYY-MM-DD. must: optional airport code or "C:XX" country that one of the stops has to be in. */
  async search(o,progress=()=>{}){
    const minN=Math.max(1,o.minN||3), maxN=Math.max(minN,o.maxN||5);
    const end=o.to&&o.to!=='ANY'?o.to:o.from, stops=[1,3].includes(o.stops)?o.stops:2;
    const t=new Date(); t.setHours(0,0,0,0);
    const outFrom=H.parse(o.outFrom)<t?H.fmt(t):o.outFrom;
    progress(`Finding every city you can fly to from ${o.from}…`);
    const [endNetList,leg1]=await Promise.all([
      MLEGS.oneWays({from:end,outFrom,outTo:o.latest,currency:o.currency,signal:o.signal,noRy:o.noRy}),      // route map of the END airport
      MLEGS.oneWays({from:o.from,outFrom,outTo:o.outTo,currency:o.currency,signal:o.signal,noRy:o.noRy})]);  // cheapest first leg per city
    // cities with a direct flight to the end airport; null = not known (a source failed), then nothing is left out for it
    const endNet=endNetList.partial?null:new Set(endNetList.map(d=>d.dest)), onEnd=c=>!endNet||endNet.has(c);
    const ry=MULTI.ryTrack(); ry.add(leg1); ry.add(endNetList);
    const backTo=c=>MLEGS.perDay(c,end,months,o.currency,o.signal,o.noRy,pdWin,ry.skip(c));   // daily fares c → END
    const onFrom=(c,w)=>MLEGS.oneWays({from:c,outFrom:w[0],outTo:w[1],currency:o.currency,signal:o.signal,noRy:o.noRy}).then(r=>ry.add(r));
    const ccOf=c=>{ const a=AP.byCode(c); return a?a.cc:''; };
    const match=c=>H.isCountry(o.must)?ccOf(c)===o.must.slice(2):c===o.must;
    const months=[]; { let d=H.parse(outFrom); d.setDate(1); while(d<=H.parse(o.latest)){ months.push(H.fmt(d)); d=new Date(d.getFullYear(),d.getMonth()+1,1); } }
    // cheapest flight home from `city`, leaving `minN..maxN` days after `day`
    const bestHome=(prices,day)=>H.homeFare(prices,day,minN,maxN,o.latest);
    const leg=MULTI.leg, lastLeg=(c,b)=>MULTI.legP(c,end,b), pdWin=[outFrom,o.latest];   // Kiwi's daily fares: only the days of the trip
    const res=[];

    if(stops===1){
      const As=MULTI.cheapestCities(leg1.filter(a=>a.dest!==end&&onEnd(a.dest)&&(!o.must||match(a.dest))),40), cities=[...new Set(As.map(a=>a.dest))];
      progress(`Checking flights on to ${end} from ${cities.length} cities…`);
      const back={}; await pool(cities,6,async c=>{ back[c]=await backTo(c); },o.signal);
      As.forEach(a=>{ const b=bestHome(back[a.dest]||{},H.parse(a.outDep.slice(0,10))); if(!b) return;
        res.push({legs:[leg(a),lastLeg(a.dest,b)],stops:[a.destCity],nights:[H.diff(H.parse(a.outDep.slice(0,10)),H.parse(b.day))],
          total:a.pp+b.price,cur:a.cur,start:a.outDep.slice(0,10),end:b.day}); });
      res.sort((x,y)=>x.total-y.total);
      return {itineraries:res,checked:{first_stops:cities.length,second_stops:0}};
    }

    if(stops===3){
      // HOME → A → B → C → END. To keep the request count sane: the 15 cheapest A, the 6 cheapest B per A, at most 40 different B.
      const day=x=>H.parse(String(x).slice(0,10));
      const win=deps=>{ const ds=deps.map(day), lo=H.add(new Date(Math.min(...ds)),minN), hi0=H.add(new Date(Math.max(...ds)),maxN), lim=H.add(H.parse(o.latest),-minN);
        const hi=hi0<lim?hi0:lim; return lo>hi?null:[H.fmt(lo),H.fmt(hi)]; };
      const fits=(prev,next)=>{ const n=H.diff(day(prev),day(next)); return n>=minN&&n<=maxN; };
      const As=leg1.filter(a=>a.dest!==end).sort((x,y)=>x.pp-y.pp).slice(0,15);
      progress(`Checking onward flights from ${As.length} cities…`);
      const ab=(await pool(As,6,async a=>{ const w=win([a.outDep]); if(!w) return [];
        const r=await onFrom(a.dest,w);
        return r.filter(b=>b.dest!==end&&b.dest!==o.from&&b.dest!==a.dest&&fits(a.outDep,b.outDep)).sort((x,y)=>x.pp-y.pp).slice(0,6).map(b=>({a,b}));
      },o.signal)).flat();
      const byB={}; ab.forEach(p=>(byB[p.b.dest]=byB[p.b.dest]||[]).push(p.b.outDep));
      const Bs=Object.keys(byB).slice(0,40);
      progress(`Checking a third city from ${Bs.length} cities…`);
      const cOpts={}; await pool(Bs,6,async b=>{ const w=win(byB[b]); if(!w) return;
        const r=await onFrom(b,w);
        cOpts[b]=r.filter(c=>c.dest!==end&&c.dest!==o.from&&c.dest!==b&&onEnd(c.dest)); },o.signal);
      // at most 40 third cities: the ones of the cheapest A → B → C, and a city you must visit
      const cBest=new Map(); ab.forEach(({a,b})=>(cOpts[b.dest]||[]).forEach(c=>{ if(c.dest===a.dest||!fits(b.outDep,c.outDep)) return;
        if(o.must&&!match(a.dest)&&!match(b.dest)&&!match(c.dest)) return;
        const v=a.pp+b.pp+c.pp, x=cBest.get(c.dest); if(x==null||v<x) cBest.set(c.dest,v); }));
      const Cs=[...cBest].sort((x,y)=>x[1]-y[1]).map(x=>x[0]).filter((c,i)=>i<40||o.must&&match(c));
      progress(`Checking flights on to ${end} from ${Cs.length} cities…`);
      const back={}; await pool(Cs,6,async c=>{ back[c]=await backTo(c); },o.signal);
      ab.forEach(({a,b})=>(cOpts[b.dest]||[]).forEach(c=>{
        if(c.dest===a.dest||!fits(b.outDep,c.outDep)) return;
        if(o.must&&!match(a.dest)&&!match(b.dest)&&!match(c.dest)) return;
        const d3=day(c.outDep), h=bestHome(back[c.dest]||{},d3); if(!h) return;
        res.push({legs:[leg(a),leg(b),leg(c),lastLeg(c.dest,h)],stops:[a.destCity,b.destCity,c.destCity],
          nights:[H.diff(day(a.outDep),day(b.outDep)),H.diff(day(b.outDep),d3),H.diff(d3,H.parse(h.day))],
          total:a.pp+b.pp+c.pp+h.price,cur:a.cur,start:String(a.outDep).slice(0,10),end:h.day});
      }));
      res.sort((x,y)=>x.total-y.total);
      return {itineraries:res,checked:{first_stops:As.length,second_stops:Bs.length,third_stops:Cs.length}};
    }

    // HOME → A → B → END: the 25 cheapest A (one request each), then at most 40 different B, the ones of the cheapest pairs
    const As=MULTI.cheapestCities(leg1.filter(a=>a.dest!==end),25,c=>!!o.must&&match(c)), nA=new Set(As.map(a=>a.dest)).size;
    progress(`Checking onward flights from ${nA} cities…`);
    const leg2=await MULTI.onward(As,a=>{ const d1=H.parse(a.outDep.slice(0,10)), f=H.add(d1,minN), to=H.add(d1,maxN), lim=H.add(H.parse(o.latest),-minN), last=to<lim?to:lim;
      return f>last?null:[H.fmt(f),H.fmt(last)]; },onFrom,o.signal);
    leg2.forEach(x=>{ x.opts=x.opts.filter(b=>b.dest!==end&&b.dest!==o.from&&b.dest!==x.a.dest&&onEnd(b.dest)&&(!o.must||match(x.a.dest)||match(b.dest))); });
    const bBest=new Map(); leg2.forEach(({a,opts})=>opts.forEach(b=>{ const s=a.pp+b.pp, c=bBest.get(b.dest); if(c==null||s<c) bBest.set(b.dest,s); }));
    const Bs=[...bBest].sort((x,y)=>x[1]-y[1]).map(x=>x[0]).filter((b,i)=>i<40||o.must&&match(b)), inB=new Set(Bs);
    progress(`Checking flights on to ${end} from ${Bs.length} cities…`);
    const back={}; await pool(Bs,6,async b=>{ back[b]=await backTo(b); },o.signal);
    leg2.forEach(({a,opts})=>opts.forEach(b=>{
      if(!inB.has(b.dest)||o.must&&!match(a.dest)&&!match(b.dest)) return;
      const d2=H.parse(b.outDep.slice(0,10)), h=bestHome(back[b.dest]||{},d2); if(!h) return;
      res.push({legs:[leg(a),leg(b),lastLeg(b.dest,h)],stops:[a.destCity,b.destCity],
        nights:[H.diff(H.parse(a.outDep.slice(0,10)),d2),H.diff(d2,H.parse(h.day))],
        total:a.pp+b.pp+h.price,cur:a.cur,start:a.outDep.slice(0,10),end:h.day});
    }));
    res.sort((x,y)=>x.total-y.total);
    return {itineraries:res,checked:{first_stops:nA,second_stops:Bs.length}};
  },
};

/* HOME → ? [→ ?] → LAST STOP → HOME (or → o.end, a different airport B). The user picks the last stop (airport, "C:XX" country
   or "ANY": every city with a direct flight to the end); the city/cities before it are found from live fares.
   o.end "ANY": the last flight goes on to the cheapest other place. Every leg is a direct flight (any airline). */
MULTI.viaLoop = async function(o,progress=()=>{}){
  const anyEnd=o.end==='ANY', anyLast=o.last==='ANY', must=o.must==='ANY'?null:o.must;
  const end=anyEnd?null:(o.end||o.from);                                // where the last flight lands (null: anywhere)
  const endName=anyEnd?'anywhere':H.cityOf(end), lastName=anyLast?'a last stop':H.cityOf(o.last);
  const minN=Math.max(1,o.minN||3), maxN=Math.max(minN,o.maxN||5), k=o.stops===2?2:1;
  const t=new Date(); t.setHours(0,0,0,0);
  const outFrom=H.parse(o.outFrom)<t?H.fmt(t):o.outFrom;
  const ccOf=c=>{ const a=AP.byCode(c); return a?a.cc:''; };
  const match=c=>H.isCountry(must)?ccOf(c)===must.slice(2):c===must;
  const months=[]; { let d=H.parse(outFrom); d.setDate(1); while(d<=H.parse(o.latest)){ months.push(H.fmt(d)); d=new Date(d.getFullYear(),d.getMonth()+1,1); } }
  const win=(day)=>{ const f=H.add(day,minN), to=H.add(day,maxN), lim=H.parse(o.latest); return f>lim?null:[H.fmt(f),H.fmt(to<lim?to:lim)]; };
  const pick=(prices,day,last)=>{ let best=null; for(let n=minN;n<=maxN;n++){ const ds=H.fmt(H.add(day,n)); if(ds>last) break;
      const p=prices[ds]; if(p&&(!best||p.price<best.price)) best={...p,day:ds}; } return best; };
  const leg=MULTI.leg, legP=MULTI.legP;
  // with Anywhere many cities qualify: keep the cheapest few per step so the request count stays sane
  const top=(l,n)=>anyLast?[...l].sort((x,y)=>x.pp-y.pp).slice(0,n):l;

  progress(`Finding every city you can fly to from ${o.from}…`);
  const [homeNet,leg1]=await Promise.all([
    anyEnd?null:MLEGS.oneWays({from:end,outFrom,outTo:o.latest,currency:o.currency,signal:o.signal,noRy:o.noRy}),
    MLEGS.oneWays({from:o.from,outFrom,outTo:o.outTo,currency:o.currency,signal:o.signal,noRy:o.noRy})]);
  // last-stop airports: must have a direct flight to the end (routes from it, read the other way)
  const homeSet=homeNet&&!homeNet.partial&&new Set(homeNet.map(d=>d.dest));   // a source failed: not known, nothing left out
  const ry=MULTI.ryTrack(); ry.add(leg1); ry.add(homeNet);
  const onFrom=(c,w)=>MLEGS.oneWays({from:c,outFrom:w[0],outTo:w[1],currency:o.currency,signal:o.signal,noRy:o.noRy}).then(r=>ry.add(r));
  const fixedLast=!anyLast&&!H.isCountry(o.last);
  const isLast=c=>c!==o.from&&c!==end&&(anyLast||(H.isCountry(o.last)?ccOf(c)===o.last.slice(2):c===o.last))&&(fixedLast||!homeSet||homeSet.has(c));
  const noneNote={itineraries:[],checked:{},note:`No direct flight ${anyLast?'':'from '+H.cityOf(o.last)+' '}${end===o.from?'back ':''}to ${endName} in these dates.`};
  // the last flight's fares per day: to the end, or (B = Anywhere) the cheapest flight from e on to any other place
  // the last stop the user typed is always asked Ryanair; one found from fares only where Ryanair has named it
  const lastFares=async(e,from,to)=>{ if(!anyEnd) return MLEGS.perDay(e,end,months,o.currency,o.signal,o.noRy,[from&&from>outFrom?from:outFrom,o.latest],e!==o.last&&ry.skip(e));
    const r=await onFrom(e,[from&&from>outFrom?from:outFrom,to||o.latest]);
    const days={}; r.filter(x=>x.dest!==o.from&&x.dest!==e).forEach(x=>{ const d=String(x.outDep).slice(0,10), c=days[d]; if(c&&c.price<=x.pp) return;
      days[d]=MLEGS.day(x); });
    return days; };
  // the last flights per day: last stop → end; B = Anywhere: per last stop AND day you get there, since a city list
  // holds only the cheapest day per place in the days asked: one long window for two arrivals loses the later one's flight
  const homeBack={}, hbKey=(e,d)=>anyEnd?e+'|'+String(d).slice(0,10):e, backOf=(e,d)=>homeBack[hbKey(e,d)]||{};
  // fetch them for list ([stop, arrival day, cost]); the cheapest first, at most 40 with Anywhere
  const backs=async list=>{ const first={}; [...list].sort((x,y)=>(x[2]||0)-(y[2]||0)).forEach(([e,d])=>{ d=String(d).slice(0,10); const k=hbKey(e,d); if(!first[k]||d<first[k].d) first[k]={e,d}; });
    progress(`Checking flights to ${endName}…`);
    const ks=Object.keys(first).filter(k=>!homeBack[k]).slice(0,anyLast||anyEnd?40:Infinity);
    await pool(ks,6,async k=>{ const {e,d}=first[k], w=anyEnd&&win(H.parse(d));
      homeBack[k]=anyEnd?(w?await lastFares(e,w[0],w[1]):{}):await lastFares(e,H.fmt(H.add(H.parse(d),minN))); },o.signal); };
  if(fixedLast&&!anyEnd){ progress(`Checking flights from ${lastName} to ${endName}…`);
    homeBack[o.last]=await lastFares(o.last); if(!Object.keys(homeBack[o.last]).length) return noneNote; }
  else if(homeSet&&![...homeSet].some(isLast)) return noneNote;
  // the cheapest first cities only (one request each): 25, or 20 when two cities come before the last stop
  const As=MULTI.cheapestCities(leg1.filter(a=>a.dest!==end&&(anyLast||!isLast(a.dest))&&(k===2||!must||match(a.dest))),k===1?25:20,c=>!!must&&match(c)), nA=new Set(As.map(a=>a.dest)).size;
  const winOf=a=>win(H.parse(a.outDep.slice(0,10)));
  const res=[];

  if(k===1){
    progress(`Checking flights from ${nA} cities to ${lastName}…`);
    const hops=(await MULTI.onward(As,winOf,onFrom,o.signal)).map(({a,opts})=>({a,opts:top(opts.filter(x=>x.dest!==a.dest&&isLast(x.dest)),5)}));
    await backs(hops.flatMap(({a,opts})=>opts.map(x=>[x.dest,x.outDep,a.pp+x.pp])));
    hops.forEach(({a,opts})=>opts.forEach(x=>{
      const d2=H.parse(x.outDep.slice(0,10)), h=H.homeFare(backOf(x.dest,x.outDep),d2,minN,maxN,o.latest); if(!h) return;
      res.push({legs:[leg(a),leg(x),legP(x.dest,end,h)],stops:[a.destCity,x.destCity],
        nights:[H.diff(H.parse(a.outDep.slice(0,10)),d2),H.diff(d2,H.parse(h.day))],total:a.pp+x.pp+h.price,cur:a.cur,start:a.outDep.slice(0,10),end:h.day});
    }));
  } else {
    progress(`Checking onward flights from ${nA} cities…`);
    const hops=(await MULTI.onward(As,winOf,onFrom,o.signal)).map(({a,opts})=>({a,
      opts:opts.filter(b=>b.dest!==o.from&&b.dest!==end&&b.dest!==a.dest&&(anyLast||!isLast(b.dest))&&(!must||match(a.dest)||match(b.dest)))}));
    // at most 40 different B, the ones of the cheapest pairs
    const bBest=new Map(); hops.forEach(({a,opts})=>opts.forEach(b=>{ const s=a.pp+b.pp, c=bBest.get(b.dest); if(c==null||s<c) bBest.set(b.dest,s); }));
    const Bs=[...bBest].sort((x,y)=>x[1]-y[1]).map(x=>x[0]).filter((b,i)=>i<40||!!must&&match(b)), inB=new Set(Bs);
    hops.forEach(h=>{ h.opts=h.opts.filter(b=>inB.has(b.dest)); });
    progress(`Checking which of ${Bs.length} cities fly to ${lastName}…`);
    // which last-stop airports each B reaches (one request per B), then daily prices for those pairs
    // one entry per last stop (Ryanair and Kiwi can both fly there, on other days): a route must not be listed twice
    const reach={}, ryOf={}; await pool(Bs,6,async b=>{ const r=await onFrom(b,[outFrom,o.latest]);
      ryOf[b]=r.ryFailed?null:(r.ryDests||new Set());                   // where Ryanair flies from b (null: not known)
      const m=new Map(); r.filter(x=>isLast(x.dest)).forEach(x=>{ const c=m.get(x.dest); if(!c||x.pp<c.pp) m.set(x.dest,x); });
      reach[b]=top([...m.values()],3); },o.signal);
    // the 120 cheapest B → last stop pairs (every B's 3 with Anywhere: 40 × 3), plus those of a city you must visit
    const pairs=Bs.flatMap(b=>(reach[b]||[]).map(x=>({b,e:x.dest,s:bBest.get(b)+x.pp}))).sort((x,y)=>x.s-y.s)
      .filter((p,i)=>i<120||!!must&&match(p.b)).map(p=>[p.b,p.e]), pairOk=new Set(pairs.map(p=>p.join('>')));
    progress(`Reading daily prices for ${pairs.length} connections…`);
    const pd={}; await pool(pairs,6,async([b,e])=>{ pd[b+'>'+e]=await MLEGS.perDay(b,e,months,o.currency,o.signal,o.noRy,[outFrom,o.latest],!!ryOf[b]&&!ryOf[b].has(e)); },o.signal);
    // the routes up to the last stop, then the last flights for the days they get there (the cheapest routes first)
    const cand=[]; hops.forEach(({a,opts})=>opts.forEach(b=>{
      const d2=H.parse(b.outDep.slice(0,10));
      (reach[b.dest]||[]).forEach(({dest:e})=>{ if(e===a.dest||!pairOk.has(b.dest+'>'+e)) return;
        const x=pick(pd[b.dest+'>'+e]||{},d2,o.latest); if(x) cand.push({a,b,e,x,d2}); });
    }));
    await backs(cand.map(({a,b,e,x})=>[e,x.day,a.pp+b.pp+x.price]));
    cand.forEach(({a,b,e,x,d2})=>{
      const d3=H.parse(x.day), h=H.homeFare(backOf(e,x.day),d3,minN,maxN,o.latest); if(!h) return;
      res.push({legs:[leg(a),leg(b),legP(b.dest,e,x),legP(e,end,h)],stops:[a.destCity,b.destCity,H.cityOf(e)],
        nights:[H.diff(H.parse(a.outDep.slice(0,10)),d2),H.diff(d2,d3),H.diff(d3,H.parse(h.day))],
        total:a.pp+b.pp+x.price+h.price,cur:a.cur,start:a.outDep.slice(0,10),end:h.day});
    });
  }
  res.sort((x,y)=>x.total-y.total);
  return {itineraries:res,checked:{first_stops:nA,last_stops:new Set(Object.keys(homeBack).map(k=>k.split('|')[0])).size}};
};

/* HOME → stop 1 → … → stop n → BACK, the stops in the user's order (o.anyOrder: in the cheapest order). Each stop: an airport, a country ("C:XX") or "ANY"
   (the fares pick). o.end: where the last flight lands (default home; "ANY": the cheapest place from the last stop).
   A stop typed as an airport reads that pair's daily fares; a country/Anywhere stop reads every flight out of the city before,
   keeping only cities that fly on to the next fixed stop. Each step keeps the cheapest partial routes
   (at most 4 per city, 15 cities, 30 before the last flight), so the request count stays sane. Every leg is a direct flight.
   o.nights: nights per stop, in the same order as o.stops (empty = minN..maxN); with anyOrder they move with their stop. */
MULTI.route = async function(o,progress=()=>{}){
  const specs=(o.stops||[]).slice(0,5).map(s=>s||'ANY'), n=specs.length;
  if(!n) return {itineraries:[],checked:{},note:'Add at least one stop.'};
  const anyEnd=o.end==='ANY', end=anyEnd?null:(o.end||o.from);
  const minN=Math.max(1,o.minN||3), maxN=Math.max(minN,o.maxN||5);
  // each stop with its own stay: exactly the nights the user gave, or minN..maxN
  const items=specs.map((sp,i)=>{ const k=Math.min(30,Math.max(0,parseInt((o.nights||[])[i],10)||0)); return {s:sp,lo:k||minN,hi:k||maxN,key:sp+'/'+k}; });
  const t=new Date(); t.setHours(0,0,0,0);
  const outFrom=H.parse(o.outFrom)<t?H.fmt(t):o.outFrom;
  const months=[]; { let d=H.parse(outFrom); d.setDate(1); while(d<=H.parse(o.latest)){ months.push(H.fmt(d)); d=new Date(d.getFullYear(),d.getMonth()+1,1); } }
  const ccOf=c=>{ const a=AP.byCode(c); return a?a.cc:''; };
  const fixed=s=>!!s&&s!=='ANY'&&!H.isCountry(s), fits=(s,c)=>s==='ANY'||(H.isCountry(s)?ccOf(c)===s.slice(2):c===s);
  const label=s=>s==='ANY'?'any city':H.cityOf(s), day=x=>String(x).slice(0,10), plus=(d,k)=>H.fmt(H.add(H.parse(d),k));
  const q={currency:o.currency,signal:o.signal,noRy:o.noRy};
  const leg=MULTI.leg, legP=MULTI.legP;
  // cities with a direct flight to `code` (read from its own routes); null = unknown, then nothing is filtered out
  const nets={}, netOf=code=>nets[code]||(nets[code]=MLEGS.oneWays({...q,from:code,outFrom,outTo:o.latest}).then(r=>r.partial?null:new Set(r.map(d=>d.dest)),()=>null));
  // leg i leaves after the stay in the city reached last (the first one in the leave window), with room for the stays still to come
  const winOf=(p,i)=>{ const lo=i?plus(p.arr,p.stay.lo):outFrom, hi0=i?plus(p.arr,p.stay.hi):o.outTo, lim=plus(o.latest,-p.left.reduce((a,x)=>a+x.lo,0)), hi=hi0<lim?hi0:lim; return lo>hi?null:[lo,hi]; };
  const cheapest=(prices,w)=>{ let best=null; for(let d=w[0];d<=w[1];d=plus(d,1)){ const p=prices[d]; if(p&&p.price!=null&&(!best||p.price<best.price)) best={...p,day:d}; } return best; };

  // o.anyOrder: each step may take any stop still left, so the cheapest order wins
  const without=(l,it)=>{ const k=l.indexOf(it); return [...l.slice(0,k),...l.slice(k+1)]; };
  const cands=p=>o.anyOrder?p.left.filter((x,k)=>p.left.findIndex(y=>y.key===x.key)===k):[p.left[0]];
  const nextOf=(p,it)=>{ const r=without(p.left,it); return !r.length?end:(o.anyOrder&&r.length>1)?null:r[0].s; };   // the stop after this one, when known
  const step=(p,l,it,at,arr,price)=>({legs:[...p.legs,l],at,arr,cost:p.cost+price,seen:[...p.seen,at],cur:p.cur,left:without(p.left,it),stay:it});
  let parts=[{legs:[],at:o.from,arr:null,cost:0,seen:[o.from],cur:o.currency,left:items,stay:null}];
  for(let i=0;i<n;i++){
    const names=[...new Set(parts.flatMap(cands).map(x=>x.s))], fx=[], open=[], out=[];
    parts.forEach(p=>{ const w=winOf(p,i); if(w) cands(p).forEach(it=>(fixed(it.s)?fx:open).push([p,w,it])); });
    progress(`Stop ${i+1} of ${n}: ${names.map(s=>fixed(s)?'flights to '+H.cityOf(s):'the cheapest '+(s==='ANY'?'cities':'cities in '+H.cityOf(s))).join(', ')}…`);
    // a stop typed as an airport: that pair's daily fares
    const pd={}, pairs=[...new Set(fx.filter(([p,,it])=>p.at!==it.s).map(([p,,it])=>p.at+'>'+it.s))];
    await pool(pairs,6,async k=>{ const [a,b]=k.split('>'); pd[k]=await MLEGS.perDay(a,b,months,o.currency,o.signal,o.noRy,[outFrom,o.latest]); },o.signal);
    fx.forEach(([p,w,it])=>{ const s=it.s, x=p.at!==s&&cheapest(pd[p.at+'>'+s]||{},w); if(x) out.push(step(p,legP(p.at,s,x),it,s,x.day,x.price)); });
    // a country or Anywhere: every flight out of the city before, only to cities that fly on to the next fixed stop
    const netSet={}, byAt={}, opts={};
    await Promise.all([...new Set(open.map(([p,,it])=>nextOf(p,it)).filter(fixed))].map(async c=>{ netSet[c]=await netOf(c); }));
    open.forEach(x=>(byAt[x[0].at]=byAt[x[0].at]||[]).push(x));
    await pool(Object.keys(byAt),6,async a=>{ const ws=byAt[a].map(x=>x[1]);
      opts[a]=await MLEGS.oneWays({...q,from:a,outFrom:ws.map(w=>w[0]).sort()[0],outTo:ws.map(w=>w[1]).sort().pop()}); },o.signal);
    open.forEach(([p,w,it])=>{ const s=it.s, nx=nextOf(p,it), net=fixed(nx)?netSet[nx]:null;
      (opts[p.at]||[]).filter(d=>fits(s,d.dest)&&!p.seen.includes(d.dest)&&!p.left.some(x=>x.s===d.dest)&&d.dest!==end&&(!net||net.has(d.dest))&&day(d.outDep)>=w[0]&&day(d.outDep)<=w[1])
        .sort((x,y)=>x.pp-y.pp).slice(0,8).forEach(d=>out.push(step(p,leg(d),it,d.dest,day(d.outDep),d.pp))); });
    out.sort((x,y)=>x.cost-y.cost);
    const per=new Map(), cap=i===n-1?30:15; parts=[];
    for(const p of out){ const k=p.at+'|'+p.left.map(x=>x.key).join(), c=per.get(k)||0; if(c>=4||(!c&&per.size>=cap)) continue; per.set(k,c+1); parts.push(p); }
    if(!parts.length) return {itineraries:[],checked:{},note:`No direct flight to ${names.map(label).join(' or ')} fits stop ${i+1} in these dates${o.nights&&o.nights.some(Boolean)?'. Try other nights for a city, or leave them empty':''}.`};
  }

  progress(`Checking the last flight ${anyEnd?'on to anywhere':'to '+H.cityOf(end)}…`);
  const ats=[...new Set(parts.map(p=>p.at))].filter(a=>a!==end), last={};
  await pool(ats,6,async a=>{
    if(!anyEnd){ last[a]=await MLEGS.perDay(a,end,months,o.currency,o.signal,o.noRy,[outFrom,o.latest]); return; }
    const lo=parts.filter(p=>p.at===a).map(p=>plus(p.arr,p.stay.lo)).sort()[0], days={};
    (await MLEGS.oneWays({...q,from:a,outFrom:lo,outTo:o.latest})).filter(x=>x.dest!==a).forEach(x=>{ const d=day(x.outDep), c=days[d]; if(c&&c.price<=x.pp) return;
      days[d]=MLEGS.day(x); });
    last[a]=days; },o.signal);
  const res=[];
  parts.forEach(p=>{ if(p.at===end) return; const h=H.homeFare(last[p.at]||{},H.parse(p.arr),p.stay.lo,p.stay.hi,o.latest); if(!h) return;
    const legs=[...p.legs,legP(p.at,end,h)];
    res.push({legs,stops:legs.slice(0,-1).map(l=>l.city||H.cityOf(l.to)),nights:legs.slice(0,-1).map((l,i)=>H.diff(H.parse(day(l.dep)),H.parse(day(legs[i+1].dep)))),
      total:p.cost+h.price,cur:p.cur,start:day(legs[0].dep),end:h.day}); });
  res.sort((x,y)=>x.total-y.total);
  if(!res.length) return {itineraries:[],checked:{},note:`No direct flight from the last stop ${anyEnd?'on to another city':'to '+H.cityOf(end)} fits these dates${o.nights&&o.nights.some(Boolean)?'. Try other nights for a city, or leave them empty':''}.`};
  return {itineraries:res,checked:{routes:parts.length}};
};

/* every multi-city search ends by naming the airlines of the Kiwi legs in the first results (one search a leg, see MLEGS.fill) */
['search','viaLoop','route'].forEach(k=>{ const run=MULTI[k];
  MULTI[k]=async function(o,progress=()=>{}){ const r=await run.call(MULTI,o,progress);
    if(r&&r.itineraries&&r.itineraries.some(it=>it.legs.some(l=>l.src==='kiwi'&&!l.airline||l.alt&&l.alt.src==='kiwi'&&!l.alt.airline))){ progress('Naming the airlines…'); await MLEGS.fill(r.itineraries,o.signal); }
    return r; }; });

/* ---------- all airlines, live: Google Flights "Explore" (SerpApi) through the local server ----------
   One search gives the cheapest flight to every destination from one airport (Pegasus, AJet, easyJet, Lufthansa…).
   Each costs one SerpApi search (the server keeps the answer for an hour), so only the home airport and the biggest one nearby are asked. */
const EXPLORE = {
  _ok:null,
  async available(){
    if(this._ok!==null) return this._ok;
    try{ const r=await NET.json('/tp/health',{},5000); this._ok=!!(r.ok&&r.data&&r.data.explore); }catch(e){ this._ok=false; }
    return this._ok;
  },
  /* the airports to ask: the home airport, and with "nearby" the closest large one (Nürnberg → Munich) */
  origins(from,nearby){ const big=nearby?AP.near(from,250,10).find(a=>a.size==='l'):null; return [from,...(big?[big.code]:[])]; },
  /* Google's airline name(s) → one code for the logo ("Lufthansa and Air Dolomiti" → LH); not in the list: the first name itself */
  _names:null,
  code(name,code){
    if(/^[A-Z0-9]{2}$/.test(code||'')) return code;
    if(!this._names){ this._names=new Map(); Object.entries(AIRLINES).forEach(([c,n])=>{ const k=n.toLowerCase(); if(!this._names.has(k)) this._names.set(k,c); }); }
    const first=String(name||'').split(/,\s*(?:and\s+)?|\s+and\s+/)[0].trim();
    return this._names.get(first.toLowerCase())||first;
  },
  /* server row → the same shape as RYANAIR results */
  norm(x,origin,cur,at){
    const a=AP.byCode(x.dest);
    return {src:'google',origin,dest:x.dest,destCity:a?(a.city||a.name):x.city,country:a?a.country:x.country,
      outDep:x.dep,outArr:null,inDep:x.ret||null,pp:x.price,cur,airline:this.code(x.airline,x.code),alName:x.airline,
      stops:x.stops||0,link:x.link||null,at};
  },
  async deals({from,dep,ret,month,dur,currency,cabin,direct,signal}){
    const p={from,currency:currency||'EUR'};
    if(dep){ p.dep=dep; if(ret) p.ret=ret; } else { p.month=month; p.dur=dur; }
    if(cabin&&cabin!=='economy') p.cabin=cabin;
    if(direct) p.direct='1';
    const r=await NET.json('/flights/explore?'+new URLSearchParams(p),{signal},40000), j=r.data||{};
    if(!r.ok||!j.ok) throw new Error(j.error||('Google Explore '+r.status));
    return (j.deals||[]).map(x=>this.norm(x,from,j.currency||p.currency,j.at));
  },
};

/* ---------- Kiwi.com: every airline, live, free, no key ----------
   The GraphQL API kiwi.com's own website uses. It allows browser access, so it works everywhere: the local server,
   Streamlit and the MCP server. Only trips you can fly on one booking: no self-transfer, no airport change,
   no bag re-check at a stop, no tickets glued by Kiwi ("virtual interlining"), no hidden-city or throw-away tricks.
   At most 1 stop (none with "Direct only"). Prices are for 1 adult, like Ryanair's. */
const KIWI = {
  URL:'https://api.skypicker.com/umbrella/v2/graphql?featureName=',
  TTL:10*60e3, _c:new Map(), TIMEOUT:20000,
  CABIN:{economy:'ECONOMY',premium_economy:'PREMIUM_ECONOMY',business:'BUSINESS',first:'FIRST_CLASS'},
  SEG:'sectorSegments{segment{code carrier{code name} source{localTime station{code}} destination{localTime station{code}}} layover{isBaggageRecheck isStationChange}}',
  /* one GraphQL call. The same call within 10 minutes is answered from memory; a failed one is not kept.
     A cancelled search stops waiting, but the request runs on, so the next search can use it. */
  async gql(name,query,variables,signal){
    NET.check(signal);
    const k=name+query+JSON.stringify(variables), now=Date.now();   // the query too: the city list is asked with different fields
    let hit=this._c.get(k);
    if(!hit||now-hit.t>=this.TTL){
      for(const [x,v] of this._c) if(now-v.t>=this.TTL) this._c.delete(x);
      // no-referrer: with the page's address in Referer, Kiwi answers with no trips at all
      const p=NET.json(this.URL+name,{method:'POST',headers:{'content-type':'application/json'},referrerPolicy:'no-referrer',body:JSON.stringify({query,variables})},this.TIMEOUT).then(r=>{
        const j=r.data||{}, d=j.data?Object.values(j.data)[0]:null;
        if(!r.ok||!d) throw new Error('Kiwi '+r.status+(j.errors&&j.errors[0]?' '+j.errors[0].message:''));
        if(d.__typename==='AppError') throw new Error('Kiwi '+(d.message||d.code));
        return d; });
      hit={t:now,p}; this._c.set(k,hit);
      p.catch(()=>{ if(this._c.get(k)===hit) this._c.delete(k); });
    }
    const stop=signal&&new Promise((_,no)=>signal.addEventListener('abort',()=>no(new Error('cancelled')),{once:true}));
    const d=await (stop?Promise.race([hit.p,stop]):hit.p);
    NET.check(signal); return d;
  },
  days:(a,b)=>({start:a+'T00:00:00',end:(b||a)+'T23:59:59'}),
  /* 'NUE' / ['NUE','MUC'] / 'C:ES' / null (anywhere) → Kiwi place ids */
  ids:c=>({ids:(Array.isArray(c)?c:c?[c]:[]).map(x=>H.isCountry(x)?'Country:'+x.slice(2):'Station:airport:'+x)}),
  /* exclude: airline codes Kiwi leaves out (the Ryanair group, where Ryanair itself is asked) */
  vars(s,{currency,direct,cabin,limit,exclude}){
    const f={limit,maxStopsCount:direct?0:1,transportTypes:['FLIGHT'],enableSelfTransfer:false,allowDifferentStationConnection:false,enableThrowAwayTicketing:false,enableTrueHiddenCity:false};
    if(exclude&&exclude.length) f.excludeCarriers=[...exclude];
    return {s:{...s,passengers:{adults:1},cabinClass:{cabinClass:this.CABIN[cabin]||'ECONOMY',applyMixedClasses:false}},f,
      o:{partner:'skypicker',currency:String(currency||'EUR').toLowerCase(),locale:'en',sortBy:'PRICE',storeSearch:false}};
  },
  query(field,input,body){ return `query($s:${input},$f:ItinerariesFilterInput,$o:ItinerariesOptionsInput){${field}(search:$s,filter:$f,options:$o){__typename ...on AppError{code message} ${body}}}`; },
  itin(rt,from,to,o){
    const it={source:this.ids(from),destination:this.ids(to),outboundDepartureDate:this.days(o.outFrom,o.outTo)};
    if(rt){ it.inboundDepartureDate=this.days(o.inFrom,o.inTo); it.nightsCount={start:Math.max(1,o.minN||1),end:o.maxN||60}; }
    return it;
  },
  /* an itinerary → the Heybe fare shape (like RYANAIR's), or null when it is not one real booking */
  norm(it,cur,at){
    const legs=[it.outbound||it.sector,it.inbound].filter(Boolean);
    if(!legs.length||!it.price||(it.travelHack&&it.travelHack.isVirtualInterlining)) return null;
    if(legs.some(l=>!l.sectorSegments||!l.sectorSegments.length||l.sectorSegments.some(s=>s.layover&&(s.layover.isBaggageRecheck||s.layover.isStationChange)))) return null;
    const [o,b]=legs.map(l=>l.sectorSegments.map(s=>s.segment)), last=x=>x[x.length-1];
    const dest=last(o).destination.station.code, a=AP.byCode(dest), al=o[0].carrier.code, inAl=b&&b[0].carrier.code!==al?b[0].carrier.code:undefined;
    const names=[...new Set([o,b||[]].flat().filter(s=>s.carrier.code!==inAl).map(s=>s.carrier.name||s.carrier.code))];
    const bo=it.bookingOptions&&it.bookingOptions.edges&&it.bookingOptions.edges[0], url=bo&&bo.node&&bo.node.bookingUrl;
    return {src:'kiwi',origin:o[0].source.station.code,dest,destCity:a?(a.city||a.name):dest,country:a?a.country:'',
      outDep:o[0].source.localTime,outArr:last(o).destination.localTime,inDep:b?b[0].source.localTime:null,inArr:b?last(b).destination.localTime:null,
      pp:+it.price.amount,cur:String(cur||'EUR').toUpperCase(),airline:al,inAirline:inAl,alName:names.join(', '),carriers:[...new Set([o,b||[]].flat().map(s=>s.carrier.code))],
      outFlight:al+o[0].code,inFlight:b?b[0].carrier.code+b[0].code:undefined,stops:o.length-1,rstops:b?b.length-1:0,
      link:url?(/^https?:/.test(url)?url:'https://www.kiwi.com'+url):null,at};
  },
  /* real trips on one route in a date window, cheapest first: a round trip when inFrom is given */
  async trips({from,to,outFrom,outTo,inFrom,inTo,minN,maxN,currency,direct,cabin,limit=20,exclude,signal}){
    const rt=!!inFrom, at=Date.now();
    const body=`...on Itineraries{itineraries{...on ${rt?'ItineraryReturn':'ItineraryOneWay'}{price{amount} travelHack{isVirtualInterlining} bookingOptions{edges{node{bookingUrl}}} `+
      (rt?`outbound{${this.SEG}} inbound{${this.SEG}}`:`sector{${this.SEG}}`)+'}}}';
    const d=await this.gql(rt?'SearchReturnItinerariesQuery':'SearchOneWayItinerariesQuery',
      this.query(rt?'returnItineraries':'onewayItineraries',rt?'SearchReturnInput':'SearchOnewayInput',body),
      this.vars({itinerary:this.itin(rt,from,to,{outFrom,outTo,inFrom,inTo,minN,maxN})},{currency,direct,cabin,limit,exclude}),signal);
    const out=(d.itineraries||[]).map(it=>this.norm(it,currency,at)).filter(Boolean).sort((a,b)=>a.pp-b.pp);
    out.full=(d.itineraries||[]).length>=Math.min(limit,50);   // Kiwi sends at most 50: more trips may exist
    return out;
  },
  /* the cheapest real trip to every city (to: null), to the cities of a country ('C:ES') or to one airport, from up to 6 airports (or a country).
     One search finds the cheapest city list; the cheapest `deep` cities are then searched on their own in the same window
     to learn the airline, the stops and the booking link (Kiwi's city list has none). A city with no real trip is dropped. */
  async anywhere({from,to,outFrom,outTo,inFrom,inTo,minN,maxN,currency,direct,cabin,deep=24,signal}){
    const rt=!!inFrom, src=(Array.isArray(from)?from:[from]).filter(Boolean).slice(0,6);
    const body='...on OnePerCityItineraries{itineraries{price{amount} source{station{code}} destination{station{code}}}}';
    const d=await this.gql(rt?'SearchReturnOnePerCityItinerariesQuery':'SearchOneWayOnePerCityItinerariesQuery',
      this.query(rt?'returnOnePerCityItineraries':'onewayOnePerCityItineraries',rt?'SearchReturnInput':'SearchOnewayInput',body),
      this.vars({itinerary:this.itin(rt,src,to,{outFrom,outTo,inFrom,inTo,minN,maxN})},{currency,direct,cabin,limit:300}),signal);
    const cities=(d.itineraries||[]).filter(x=>x.price&&x.source&&x.destination&&!src.includes(x.destination.station.code))
      .map(x=>({from:x.source.station.code,to:x.destination.station.code,pp:+x.price.amount})).sort((a,b)=>a.pp-b.pp).slice(0,deep);
    const out=[];
    await pool(cities,4,async c=>{
      try{ const t=await this.trips({from:c.from,to:c.to,outFrom,outTo,inFrom,inTo,minN,maxN,currency,direct,cabin,limit:10,signal}); if(t[0]) out.push(t[0]); }
      catch(e){ if(/cancelled/.test(e&&e.message)) throw e; } },signal);
    NET.check(signal);
    return out;
  },
  /* every city with a direct flight from one airport in the window, the cheapest each, with its departure and arrival time:
     ONE search, for the multi-city legs (like RYANAIR.oneWays). Kiwi's city list names no airline: airline null (MLEGS.fill names it) */
  async cities({from,outFrom,outTo,currency,direct=true,cabin,exclude,signal}){
    const at=Date.now(), cur=String(currency||'EUR').toUpperCase();
    const body='...on OnePerCityItineraries{itineraries{price{amount} source{localTime station{code}} destination{localTime station{code}}}}';
    const d=await this.gql('SearchOneWayOnePerCityItinerariesQuery',this.query('onewayOnePerCityItineraries','SearchOnewayInput',body),
      this.vars({itinerary:this.itin(false,from,null,{outFrom,outTo})},{currency,direct,cabin,limit:300,exclude}),signal);
    return (d.itineraries||[]).filter(x=>x.price&&x.source&&x.destination&&x.source.localTime&&x.destination.station.code!==from).map(x=>{
      const dest=x.destination.station.code, a=AP.byCode(dest);
      return {src:'kiwi',origin:x.source.station.code,dest,destCity:a?(a.city||a.name):dest,country:a?a.country:'',outDep:x.source.localTime,outArr:x.destination.localTime||null,
        pp:+x.price.amount,cur,airline:null,alName:'',stops:direct?0:null,at}; });
  },
  /* {YYYY-MM-DD: fare} with the cheapest real one-way flight each day, start..end (like RYANAIR.perDay, plus airline, stops and link).
     When that is a Ryanair flight, the cheapest other airline rides along as .alt. Kiwi sends at most 50 trips per search,
     so the days are asked o.chunk days at a time (a week; the multi-city legs, direct only, ask the whole window at once),
     a longer chunk that came back full is asked again a week at a time, and a full week day by day for the days it left out.
     o.exclude: airlines Kiwi leaves out (the Ryanair group, when Ryanair itself is asked). */
  async perDay(from,to,start,end,currency,direct,cabin,signal,o={}){
    const today=H.fmt(new Date()); if(start<today) start=today;
    const split=(a,b,n)=>{ const out=[]; for(let d=H.parse(a);H.fmt(d)<=b;d=H.add(d,n)){ const e=H.fmt(H.add(d,n-1)); out.push([H.fmt(d),e>b?b:e]); } return out; };
    const trips=[], weeks=[], again=[], ask=(a,b)=>this.trips({from,to,outFrom:a,outTo:b,currency,direct,cabin,limit:50,exclude:o.exclude,signal});
    const full=(t,a,b)=>{ if(H.diff(H.parse(a),H.parse(b))>=7){ weeks.push(...split(a,b,7)); return; }
      const have=new Set(t.map(x=>x.outDep.slice(0,10)));
      for(let d=H.parse(a);H.fmt(d)<=b;d=H.add(d,1)) if(!have.has(H.fmt(d))) again.push(H.fmt(d)); };
    await pool(split(start,end,Math.max(1,o.chunk||7)),3,async([a,b])=>{ const t=await ask(a,b); trips.push(...t); if(t.full) full(t,a,b); },signal);
    await pool(weeks,3,async([a,b])=>{ const t=await ask(a,b); trips.push(...t); if(t.full) full(t,a,b); },signal);
    await pool(again,3,async d=>{ trips.push(...await ask(d,d)); },signal);
    const best=new Map(); trips.forEach(t=>H.keepBest(best,t.outDep.slice(0,10),t));
    const day=t=>({price:t.pp,cur:t.cur,dep:t.outDep,arr:t.outArr,airline:t.airline,alName:t.alName,stops:t.stops,link:t.link,at:t.at,src:'kiwi',outFlight:t.outFlight});
    const out={}; best.forEach((t,k)=>{ out[k]=day(t); if(t.alt) out[k].alt=day(t.alt); });
    return out;
  },
  /* the page to book a fare for these travellers (Kiwi's link is for 1 adult). After an hour, or with no link: Kiwi's search for the same days */
  book(d,adults=1,children=0){
    if(d.link&&(!d.at||Date.now()-d.at<3600e3)) return d.link.replace(/([?&]passengers=)[^&]*/,`$1${adults}-${children}-0`);
    return this.searchUrl({from:d.origin,to:d.dest,dep:String(d.outDep||d.dep||'').slice(0,10),ret:d.inDep?String(d.inDep).slice(0,10):null,adults,children});
  },
  searchUrl(o){ return `https://www.kiwi.com/en/search/results/${o.from}/${o.to}/${o.dep}/${o.ret||'no-return'}?adults=${o.adults||1}&children=${o.children||0}&sortBy=price`; },
};

const FARES = {
  /* the cheapest fare each day a→b: Ryanair live, plus every other airline live from Kiwi (o.kiwi=[first,last] day: Kiwi is asked
     for those days only, o.cabin; o.exclude, o.chunk: see KIWI.perDay). Ryanair's own price wins for a Ryanair flight and on a tie;
     when the day's best is Ryanair, the cheapest other airline rides along as .alt (for "Without Ryanair").
     o.noRy: Ryanair is not asked. Kiwi is asked in the currency Ryanair answers in, so the days compare (TRY: EUR).
     o.skipRy: Ryanair is not asked (it does not fly a→b), Kiwi still in Ryanair's currency */
  async perDay(from,to,months,currency,direct,signal,o={}){
    const failed={[NET.FAILED]:true}, askRy=!o.noRy&&!o.skipRy;
    const soft=p=>p.catch(e=>{ if(/cancelled/.test(e&&e.message)) throw e; return askRy?{}:failed; });   // another source failing must not hide Ryanair
    const kiwi=cur=>soft(KIWI.perDay(from,to,o.kiwi[0],o.kiwi[1],cur,direct,o.cabin,signal,{exclude:o.exclude,chunk:o.chunk}));
    const kcur=o.noRy?currency:RYANAIR.cur(currency);
    let [ry,kw]=await Promise.all([
      !askRy?{}:RYANAIR.perDay(from,to,months,currency,signal).then(r=>{ Object.values(r).forEach(v=>{ v.airline='FR'; v.stops=0; v.src='ryanair'; delete v.alt; }); return r; }),
      o.kiwi?kiwi(kcur):{} ]);
    const rc=(Object.values(ry).find(v=>v&&v.cur)||{}).cur;
    if(o.kiwi&&rc&&rc!==kcur) kw=await kiwi(rc);                // Ryanair answered in yet another currency: ask Kiwi again in that one
    const out={};
    new Set([...Object.keys(ry),...Object.keys(kw)]).forEach(d=>{
      const r=ry[d], others=[kw[d],kw[d]&&kw[d].alt].filter(v=>v&&!(r&&H.isRyanair(v)));   // Ryanair answered: its own price, not a resold one
      const pool=[r,...others].filter(Boolean); if(!pool.length) return;
      pool.forEach(v=>{ delete v.alt; });
      const top=pool.reduce((a,b)=>b.price<a.price?b:a), other=pool.filter(v=>!H.isRyanair(v)).reduce((a,b)=>!a||b.price<a.price?b:a,null);
      if(other&&other!==top&&H.isRyanair(top)) top.alt=other;
      out[d]=top; });
    if((ry[NET.FAILED]||kw[NET.FAILED])&&!Object.keys(out).length) out[NET.FAILED]=true;   // nothing at all, and the source asked did not answer
    return out;
  },
};

/* ---------- flights page: each tab (trip type) keeps its own search; people, cabin, currency and filters stay shared ---------- */
const TABS = {
  KEYS:['from','to','city','start','end','flex','nearby','minNights','budget','direct','viaMid','viaLast','viaEnd',
    'mcStops','mcCities','mcMin','mcMax','mcMust','meetFrom','legs','legGap','routeStops','routeEnd','routeAnyOrder','routeNights'],
  save(tab,t){ const all=H.load('tabs',{}); all[tab]=Object.fromEntries(TABS.KEYS.filter(k=>k in t).map(k=>[k,t[k]])); H.save('tabs',all); },
  /* the saved search of a tab, or the defaults for a tab never used. Dates that have passed move to a week from today. */
  patch(tab){
    const today=new Date(); today.setHours(0,0,0,0);
    const p={from:'NUE',to:'ANY',city:'',start:H.fmt(H.add(today,30)),end:H.fmt(H.add(today,37)),flex:2,nearby:true,minNights:0,budget:0,direct:false,
      viaMid:null,viaLast:null,viaEnd:null,mcMust:null,mcStops:1,mcCities:2,mcMin:3,mcMax:5,meetFrom:null,legs:[],legGap:1,routeStops:['ANY','ANY'],routeEnd:null,routeAnyOrder:false,routeNights:[],...(H.load('tabs',{})[tab]||{})};
    if(H.parse(p.start)<today){ const len=Math.max(1,H.diff(H.parse(p.start),H.parse(p.end)||H.parse(p.start)));
      p.start=H.fmt(H.add(today,7)); p.end=H.fmt(H.add(today,7+len)); }
    return p;
  },
};

/* ---------- meet-up: two people from two home cities meet in one place, then each flies home ----------
   Same arrival and same return days come first; then one of them landing or leaving up to `flex` days apart. */
const MEET = {
  /* combine four per-day fare maps ({YYYY-MM-DD:{price,…}}): a = you, b = friend.
     o: {start, end, flex, today}. One combo per (arrival gap, return gap), the cheapest; ordered by gap, then price.
     gapOut/gapBack: days the friend lands/leaves after you (negative = before). */
  combos(aOut,aBack,bOut,bBack,o){
    const f=Math.max(0,o.flex|0);
    const days=c=>Array.from({length:2*f+1},(_,i)=>H.fmt(H.add(H.parse(c),i-f))).filter(d=>!o.today||d>=o.today);
    const has=(m,d)=>!!(m&&m[d]&&m[d].price!=null), gap=(x,y)=>H.diff(H.parse(x),H.parse(y));
    const outs=days(o.start), backs=days(o.end), best=new Map();
    for(const ao of outs){ if(!has(aOut,ao)) continue;
      for(const bo of outs){ if(!has(bOut,bo)) continue; const gO=gap(ao,bo); if(Math.abs(gO)>f) continue;
        for(const ab of backs){ if(!has(aBack,ab)||ab<=ao) continue;
          for(const bb of backs){ if(!has(bBack,bb)||bb<=bo) continue; const gB=gap(ab,bb); if(Math.abs(gB)>f) continue;
            const from=ao>bo?ao:bo, to=ab<bb?ab:bb; if(to<=from) continue;   // at least one night together
            const total=aOut[ao].price+aBack[ab].price+bOut[bo].price+bBack[bb].price, k=gO+','+gB, c=best.get(k);
            if(!c||total<c.total) best.set(k,{a:{out:{day:ao,...aOut[ao]},back:{day:ab,...aBack[ab]}},b:{out:{day:bo,...bOut[bo]},back:{day:bb,...bBack[bb]}},
              gapOut:gO,gapBack:gB,gap:Math.abs(gO)+Math.abs(gB),together:gap(from,to),total,cur:aOut[ao].cur}); } } } }
    return [...best.values()].sort(MEET.order);
  },
  order:(p,q)=>p.gap-q.gap||p.total-q.total,
  /* o: {a, b (home airports), to (airport, a country 'C:ES' or 'ANY'), start, end, flex, currency, noRy, max (Anywhere or a country: cities to check), signal} */
  async search(o,progress=()=>{}){
    const t=new Date(); t.setHours(0,0,0,0); const today=H.fmt(t), f=Math.max(0,o.flex|0);
    let first=H.fmt(H.add(H.parse(o.start),-f)); if(first<today) first=today;
    const outTo=H.fmt(H.add(H.parse(o.start),f)), latest=H.fmt(H.add(H.parse(o.end),f));
    let dests;
    const toCC=H.isCountry(o.to)?o.to.slice(2):null, inC=toCC?` in ${H.cityOf(o.to)}`:'';   // a country: its cities, found like Anywhere
    if(o.to&&o.to!=='ANY'&&!toCC) dests=[{code:o.to}];
    else {
      progress(`Finding cities${inC} with direct flights from both ${o.a} and ${o.b}…`);
      const [la,lb]=await Promise.all([o.a,o.b].map(c=>MLEGS.oneWays({from:c,outFrom:first,outTo,currency:o.currency,signal:o.signal,noRy:o.noRy}).catch(()=>[])));
      NET.check(o.signal);
      const cheapA=new Map(); la.forEach(x=>{ const c=cheapA.get(x.dest); if(!c||x.pp<c.pp) cheapA.set(x.dest,x); });
      const both=new Map();
      lb.forEach(x=>{ const a=cheapA.get(x.dest); if(!a||x.dest===o.a||x.dest===o.b) return;
        if(toCC&&(AP.byCode(x.dest)||{}).cc!==toCC) return;
        const s=a.pp+x.pp, c=both.get(x.dest); if(!c||s<c.s) both.set(x.dest,{code:x.dest,s}); });
      dests=[...both.values()].sort((p,q)=>p.s-q.s).slice(0,o.max||10);
      if(!dests.length) return {results:[],checked:0,note:`No city${inC} has direct flights from both ${o.a} and ${o.b} on these dates.`};
    }
    const months=[]; for(let d=new Date(H.parse(first).getFullYear(),H.parse(first).getMonth(),1);d<=H.parse(latest);d=new Date(d.getFullYear(),d.getMonth()+1,1)) months.push(H.fmt(d));
    let n=0;
    const per=await pool(dests,2,async d=>{
      progress(`Checking daily fares${dests.length>1?` to ${H.cityOf(d.code)} (${++n}/${dests.length})`:''}…`);
      const legs=await Promise.all([[o.a,d.code],[d.code,o.a],[o.b,d.code],[d.code,o.b]].map(([x,y])=>MLEGS.perDay(x,y,months,o.currency,o.signal,o.noRy,[first,latest]).catch(()=>({}))));
      return MEET.combos(...legs,{start:o.start,end:o.end,flex:f,today}).map(c=>({...c,dest:d.code}));
    },o.signal);
    return {results:per.flat().sort(MEET.order),checked:dests.length};
  },
};

/* ---------- my flights: direct flights the user picked (A→B, B→C, D→A…; a gap is covered by train or bus),
   the best dates for all of them as one trip, in order, with at least `gap` nights between two flights ---------- */
const LEGS = {
  /* allowed days and wished day per leg. A leg with its own day: that day ±flex. Otherwise the first leg leaves
     around start, the last one around end, the ones between anywhere in the trip, wished evenly spaced. */
  windows(legs,o){
    const f=Math.max(0,o.flex|0), n=legs.length, len=H.diff(H.parse(o.start),H.parse(o.end));
    const span=(a,b)=>{ const out=[]; for(let d=H.parse(a);d<=H.parse(b);d=H.add(d,1)){ const s=H.fmt(d); if(!o.today||s>=o.today) out.push(s); } return out; };
    const around=c=>span(H.fmt(H.add(H.parse(c),-f)),H.fmt(H.add(H.parse(c),f)));
    return legs.map((l,i)=>({
      target:l.day||(n===1?o.start:H.fmt(H.add(H.parse(o.start),Math.round(i*len/(n-1))))),
      allowed:l.day?around(l.day):i===0?around(o.start):i===n-1?around(o.end):span(H.fmt(H.add(H.parse(o.start),-f)),H.fmt(H.add(H.parse(o.end),f)))}));
  },
  /* cheapest dated plan over per-day fare maps; perDay = cost of each day away from the wished day (0 = cheapest only).
     null when no plan keeps the order and the gap. */
  plan(maps,wins,gap,perDay){
    const rows=[];
    for(let i=0;i<maps.length;i++){
      const row=new Map(), prev=rows[i-1];
      for(const d of wins[i].allowed){ const f=maps[i]&&maps[i][d]; if(!f||f.price==null) continue;
        const cost=f.price+perDay*Math.abs(H.diff(H.parse(wins[i].target),H.parse(d)));
        if(!prev){ row.set(d,{cost,back:null}); continue; }
        let b=null; for(const [pd,v] of prev) if(H.diff(H.parse(pd),H.parse(d))>=gap&&(!b||v.cost<b.cost)) b={cost:v.cost,pd};
        if(b) row.set(d,{cost:cost+b.cost,back:b.pd}); }
      if(!row.size) return null; rows.push(row); }
    let d=null, c=Infinity; for(const [k,v] of rows[rows.length-1]) if(v.cost<c){ c=v.cost; d=k; }
    const days=[]; for(let i=rows.length-1;i>=0;i--){ days.unshift(d); d=rows[i].get(d).back; }
    return days.map((day,i)=>({...maps[i][day],day}));
  },
  /* up to three different plans: cheapest, a balance of price and spacing, closest to the wished days */
  packages(maps,wins,gap){
    const out=[], seen=new Set();
    [['Cheapest',0],['Best balance',6],['Closest to your days',25]].forEach(([label,w])=>{
      const fl=LEGS.plan(maps,wins,gap,w); if(!fl) return; const k=fl.map(x=>x.day).join(); if(seen.has(k)) return; seen.add(k);
      out.push({label,flights:fl,total:fl.reduce((a,x)=>a+x.price,0),cur:fl[0].cur}); });
    return out;
  },
  /* o: {legs:[{from,to,day?}], start, end, flex, gap, currency, noRy, signal} */
  async search(o,progress=()=>{}){
    const t=new Date(); t.setHours(0,0,0,0);
    const wins=LEGS.windows(o.legs,{...o,today:H.fmt(t)}), all=wins.flatMap(w=>w.allowed).sort();
    if(!all.length) return {packages:[],missing:[],note:'These dates are in the past. Pick dates from today on.'};
    const months=[]; for(let d=new Date(H.parse(all[0]).getFullYear(),H.parse(all[0]).getMonth(),1);d<=H.parse(all[all.length-1]);d=new Date(d.getFullYear(),d.getMonth()+1,1)) months.push(H.fmt(d));
    progress(`Checking daily fares for ${o.legs.length} flight${o.legs.length>1?'s':''}…`);
    const maps=await Promise.all(o.legs.map(l=>MLEGS.perDay(l.from,l.to,months,o.currency,o.signal,o.noRy,[all[0],all[all.length-1]]).catch(()=>({}))));
    NET.check(o.signal);
    const missing=o.legs.map((l,i)=>wins[i].allowed.some(d=>maps[i][d]&&maps[i][d].price!=null)?-1:i).filter(i=>i>=0);
    const packages=missing.length?[]:LEGS.packages(maps,wins,Math.max(0,o.gap|0)).map(p=>({...p,flights:p.flights.map((f,i)=>({...f,from:o.legs[i].from,to:o.legs[i].to}))}));
    return {packages,missing};
  },
};

/* ---------- trip costs besides flights and stays: buses, trains, anything typed in.
   Shown in the stay planner's total on the hotels page. price: for everyone, or per person when pp. ---------- */
const COSTS = {
  KEY:'tripCosts',
  list(){ const l=H.load(this.KEY,[]); return Array.isArray(l)?l:[]; },
  /* {kind, title, sub, price, cur, pp, fix?} -> id, or null for a missing or negative price.
     fix: a part paid once a booking, whatever the travellers (FlixBus's platform fee: 2 × €20.38 was €1.39 too much) */
  add(c){
    const price=Math.round(parseFloat(String(c.price).replace(',','.'))*100)/100, fix=Math.round((+c.fix||0)*100)/100;
    if(!Number.isFinite(price)||price<0) return null;
    const id=Date.now().toString(36)+Math.random().toString(36).slice(2,6), l=this.list();
    l.push({id,kind:c.kind||'other',title:String(c.title||'Other').trim().slice(0,120),sub:String(c.sub||'').trim().slice(0,160),price,cur:String(c.cur||'EUR').toUpperCase(),pp:!!c.pp,
      ...(fix>0?{fix}:{})});
    H.save(this.KEY,l); return id;
  },
  remove(id){ H.save(this.KEY,this.list().filter(c=>c.id!==id)); },
  /* the total in `cur` for `pax` travellers; costs in another currency are left out (no exchange rates) and listed in `other` */
  sum(cur,pax=1){ const items=this.list(), mine=items.filter(c=>c.cur===cur);
    return {total:Math.round(mine.reduce((s,c)=>s+c.price*(c.pp?pax:1)+(+c.fix||0),0)*100)/100,items,other:items.filter(c=>c.cur!==cur)}; },
  /* the "➕ Trip cost" button on a ride; ask: no price known (timetable trains), so it asks for the one found */
  button(c){ return `<button type="button" class="btn ghost sm cost-add" data-cost="${H.esc(JSON.stringify(c))}">➕ Trip cost</button>`; },
};
document.addEventListener('click',e=>{
  const b=e.target&&e.target.closest&&e.target.closest('[data-cost]'); if(!b) return;
  let c; try{ c=JSON.parse(b.dataset.cost); }catch(err){ return; }
  if(c.ask){ const v=prompt(`Price you found for ${c.title}, for everyone (${c.cur}):`,''); if(v===null) return; c.price=v; }
  if(!COSTS.add(c)){ H.toast('Enter a price, e.g. 49.90'); return; }
  b.textContent='✓ Added'; b.disabled=true; H.toast('Added to your trip cost. See the total on Hotels');
});

/* ---------- buses and trains: FlixBus (prices, also FlixTrain) and Transitous (European train timetables).
   Both answer the browser directly, so this works without the local server too. ---------- */
const dmy=iso=>iso.slice(8,10)+'.'+iso.slice(5,7)+'.'+iso.slice(0,4);
const FLIX = {
  base:'https://global.api.flixbus.com',
  async cities(q,signal){
    if(!q||q.trim().length<2) return [];
    const r=await NET.json(`${this.base}/search/autocomplete/cities?`+new URLSearchParams({q:q.trim(),lang:'en',country:'de',flixbus_cities_only:'false'}),{signal},10000);
    return (r.ok&&Array.isArray(r.data)?r.data:[]).slice(0,8).map(c=>({id:c.id,name:c.name,country:String(c.country||'').toUpperCase(),
      lat:c.location&&c.location.lat,lon:c.location&&c.location.lon}));
  },
  /* the town of `list` nearest a station {lat, lon}, within km; null when none is that near.
     "Frankfurt (Oder)" asked as "Frankfurt" got Frankfurt am Main's trains, 500 km away. No place to compare: the first. */
  nearest(list,at,km=25){
    if(!at||at.lat==null||at.lon==null) return list[0]||null;
    const d=c=>c.lat==null?Infinity:111.2*Math.hypot(c.lat-at.lat,(c.lon-at.lon)*Math.cos(at.lat*Math.PI/180));
    const best=list.reduce((a,c)=>!a||d(c)<d(a)?c:a,null);
    return best&&d(best)<=km?best:null;
  },
  /* one day's rides, cheapest first (not the next night's: "after midnight rides" made a 01:15 bus the cheapest of the day before) */
  async search({from,to,date,adults,currency,signal}){
    const r=await NET.json(`${this.base}/search/service/v4/search?`+new URLSearchParams({from_city_id:from,to_city_id:to,departure_date:dmy(date),
      products:JSON.stringify({adult:adults||1}),currency:currency||'EUR',locale:'en',search_by:'cities'}),{signal},15000);
    if(!r.ok) throw new Error('FlixBus '+r.status);
    return FLIX.parse(r.data,{from,to,date,adults,currency});
  },
  /* {dep, arr (ISO with offset), mins, price (all travellers, with FlixBus's platform fee), cur, transfers, seats, modes ['bus'|'train'], fromSt, toSt, url} */
  parse(d,q){
    const st=(d&&d.stations)||{};
    return ((d&&d.trips)||[]).flatMap(t=>Object.values(t.results||{}))
      .filter(x=>x&&x.status==='available'&&x.price&&x.price.total!=null&&x.departure&&x.arrival&&(!q.date||String(x.departure.date).slice(0,10)===q.date))
      .map(x=>({dep:x.departure.date,arr:x.arrival.date,mins:x.duration?(x.duration.hours||0)*60+(x.duration.minutes||0):0,
        price:x.price.total_with_platform_fee!=null?x.price.total_with_platform_fee:x.price.total,
        fee:x.price.total_with_platform_fee!=null?Math.max(0,Math.round((x.price.total_with_platform_fee-x.price.total)*100)/100):0,cur:q.currency||'EUR',transfers:Math.max(0,(x.legs||[]).length-1),seats:x.available?x.available.seats:null,
        modes:[...new Set((x.legs||[]).map(l=>l.means_of_transport).filter(Boolean))],
        fromSt:(st[x.departure.station_id]||{}).name||'',toSt:(st[x.arrival.station_id]||{}).name||'',url:FLIX.bookUrl(q)}))
      .sort((a,b)=>a.price-b.price);
  },
  /* the popular places reachable from a city, with FlixBus's usual price range: {id, name, country, min, avg, mins, train} */
  async reachable(id,currency,signal){
    const r=await NET.json(`${this.base}/cms/cities/${id}/reachable?`+new URLSearchParams({language:'en',country:'de'}),{signal},15000);
    if(!r.ok) throw new Error('FlixBus '+r.status);
    return FLIX.parseReachable(r.data,currency);
  },
  parseReachable(d,currency){
    const cur=currency||'EUR';
    return ((d&&d.result)||[]).filter(c=>c&&c.uuid&&c.price).map(c=>{ const p=c.price[cur]||c.price.EUR||Object.values(c.price)[0]||{};
      return {id:c.uuid,name:c.name,country:c.country,min:p.min,avg:p.avg,cur:c.price[cur]?cur:'EUR',mins:Math.round(c.min_duration||0),
        train:(c.transportation_category||[]).includes('train'),bus:(c.transportation_category||[]).includes('bus')}; }).filter(c=>c.min!=null);
  },
  /* the shop that sells in each currency of the menu: shop.flixbus.com sells in US dollars only (a €25.88 ride opened as $29.98) */
  SHOPS:{EUR:'shop.global.flixbus.com',GBP:'shop.flixbus.co.uk',PLN:'shop.flixbus.pl',HUF:'shop.flixbus.hu',CZK:'shop.flixbus.cz',
    SEK:'shop.flixbus.se',DKK:'shop.flixbus.dk',NOK:'shop.flixbus.no',TRY:'shop.flixbus.com.tr',USD:'shop.flixbus.com'},
  bookUrl(q){ const p={departureCity:q.from,arrivalCity:q.to,rideDate:dmy(q.date),adult:q.adults||1,_locale:'en'};
    if(q.back) p.backRideDate=dmy(q.back);                                // round trip: both ways in one booking
    return `https://${FLIX.SHOPS[q.currency]||FLIX.SHOPS.EUR}/search?`+new URLSearchParams(p); },
};
const TRANSIT = {
  base:'https://api.transitous.org/api/v1',
  /* stations and towns for a name: {name, lat, lon, tz, country, kind, local?} (local: the town's own name, e.g. München) */
  async places(q,signal){
    if(!q||q.trim().length<2) return [];
    const r=await NET.json(`${this.base}/geocode?`+new URLSearchParams({text:q.trim()}),{signal},10000);
    const seen=new Set();
    return (r.ok&&Array.isArray(r.data)?r.data:[]).filter(p=>p.type==='STOP'||p.type==='PLACE')
      .map(p=>{ const o={name:p.name,lat:p.lat,lon:p.lon,tz:p.tz||'',country:p.country||'',kind:p.type==='STOP'?'Station':'Town'};
        const a=p.type==='PLACE'&&(p.areas||[]).find(x=>x.default); if(a&&a.name&&a.name!==p.name) o.local=a.name; return o; })
      .filter(p=>{ const k=p.name+'|'+p.country; if(seen.has(k)) return false; seen.add(k); return true; }).slice(0,8);
  },
  /* a town's main station (Hbf, Centrale, Termini, hl.n.…) within 20 km, in its country; null when none is found.
     Asked under its name and its local name ("Munich" knows few stations, "München" finds München Hbf). */
  MAIN:[/\b(hbf|hauptbahnhof)\b/i,/hl\.? ?n\.?$|hlavn/i,/\b(centrale|centraal|central station|centralstation|termini|główny|glowny|centralna|keleti|hovedbaneg|sentralstasjon)\b/i,/\bhb$| h$/i,/\bcentral\b/i],
  _main:new Map(),
  async mainStation(town,signal){
    const k=[town.name,town.country,town.lat,town.lon].join('|');
    if(this._main.has(k)) return this._main.get(k);
    const R=6371, rad=x=>x*Math.PI/180, km=p=>{ const a=rad(p.lat-town.lat), b=rad(p.lon-town.lon);
      return 2*R*Math.asin(Math.sqrt(Math.sin(a/2)**2+Math.cos(rad(town.lat))*Math.cos(rad(p.lat))*Math.sin(b/2)**2)); };
    const texts=[...new Set([town.name,town.local].filter(Boolean))];
    const lists=await Promise.all(texts.map(t=>NET.json(`${this.base}/geocode?`+new URLSearchParams({text:t,type:'STOP',place:town.lat+','+town.lon}),{signal},10000)
      .then(r=>r.ok&&Array.isArray(r.data)?r.data:[]).catch(()=>[])));
    const rank=n=>{ const i=this.MAIN.findIndex(re=>re.test(n)); return i<0?99:i; };
    const best=lists.flat().filter(p=>p&&p.type==='STOP'&&p.lat!=null&&(!town.country||p.country===town.country)&&km(p)<=20&&!/\bbus\b/i.test(p.name))
      .map(p=>({p,r:rank(p.name),d:km(p)})).filter(x=>x.r<99).sort((a,b)=>a.r-b.r||a.d-b.d)[0];
    const st=best?{name:best.p.name,lat:best.p.lat,lon:best.p.lon,tz:best.p.tz||'',country:best.p.country||'',kind:'Station'}:null;
    if(!signal||!signal.aborted) this._main.set(k,st);
    return st;
  },
  /* trains leaving after `time` (ISO); cursor: the `next` of an earlier answer, for later trains.
     A town leaves from (or arrives at) its main station when one is found; {from, to} say which places were used. */
  async plan({from,to,time,cursor,signal}){
    const at=async p=>p.kind==='Town'?(await this.mainStation(p,signal).catch(()=>null))||p:p;
    [from,to]=await Promise.all([at(from),at(to)]);
    const p={fromPlace:from.lat+','+from.lon,toPlace:to.lat+','+to.lon,time,transitModes:'RAIL',numItineraries:'6'};
    if(cursor) p.pageCursor=cursor;
    const r=await NET.json(`${this.base}/plan?`+new URLSearchParams(p),{signal},30000);
    if(!r.ok) throw new Error('Transitous '+r.status);
    return {trips:TRANSIT.parse(r.data),next:(r.data&&r.data.nextPageCursor)||null,from,to};
  },
  /* {dep, arr (ISO), mins, transfers, legs:[{name, from, to, dep, arr, agency, url}]} — walks left out, also from the times:
     the first train's departure and the last one's arrival, as on the ticket (with the walks, ICE 08:36 showed as 08:33) */
  parse(d){
    return ((d&&d.itineraries)||[]).map(it=>{ const L=(it.legs||[]).filter(l=>l.mode!=='WALK'); if(!L.length) return null;
      const dep=L[0].startTime||it.startTime, arr=L[L.length-1].endTime||it.endTime, ms=Date.parse(arr)-Date.parse(dep);
      return {dep,arr,mins:ms>0?Math.round(ms/60000):Math.round((it.duration||0)/60),transfers:it.transfers||0,
        legs:L.map(l=>({name:l.displayName||l.routeShortName||l.tripShortName||l.mode,from:(l.from||{}).name||'',to:(l.to||{}).name||'',
          fromAt:[(l.from||{}).lat,(l.from||{}).lon],toAt:[(l.to||{}).lat,(l.to||{}).lon],
          dep:l.startTime,arr:l.endTime,agency:l.agencyName||'',url:l.agencyUrl||''}))}; }).filter(Boolean);
  },
  /* "Check price" on bahn.de only when DB sells the whole trip: not with a FlixTrain in it (DB does not sell those) */
  isFlix:it=>it.legs.every(x=>/flix/i.test(x.agency)),
  isDB:it=>it.legs.some(x=>/DB |Deutsche Bahn/i.test(x.agency))&&!it.legs.some(x=>/flix/i.test(x.agency)),
  /* date + time at a station (its time zone tz) -> ISO; the phone's own zone when tz is unknown.
     "8 Jan after 00:30" on a phone set to Istanbul time asked for 7 Jan 22:30 in Berlin. */
  at(date,time,tz){
    const [y,m,d]=date.split('-').map(Number), [h,mi]=String(time||'08:00').split(':').map(Number), want=Date.UTC(y,m-1,d,h,mi);
    if(!tz) return new Date(y,m-1,d,h,mi).toISOString();
    try{ const f=new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
      let t=want;
      for(let i=0;i<2;i++){ const p=Object.fromEntries(f.formatToParts(new Date(t)).map(x=>[x.type,x.value]));
        t+=want-Date.UTC(+p.year,p.month-1,+p.day,+p.hour,+p.minute); }
      return new Date(t).toISOString(); }catch(e){ return new Date(y,m-1,d,h,mi).toISOString(); }
  },
  /* the day (YYYY-MM-DD) of a time at a station */
  day(iso,tz){ try{ return new Date(iso).toLocaleDateString('sv-SE',{timeZone:tz||undefined}); }catch(e){ return String(iso).slice(0,10); } },
  /* where to buy, without waiting: the first operator's site (bahn.de for DB trips). dbLink() makes the filled-in bahn.de search. */
  bookUrl(it){
    const l=it.legs[0];
    return TRANSIT.isDB(it)||!l.url?'https://www.bahn.de':l.url;
  },
  /* DB station numbers (EVA) with places: [[eva, lat, lon, name]], from Trainline's open station list (ODbL), loaded on first use;
     from the public copy of this site's code when the site has no data folder (the Streamlit build), else "Check price" opened bahn.de's home page */
  _db:null,
  DB_COPY:'https://raw.githubusercontent.com/okanzka/holi/main/data/db-stations.json',
  dbStations(){
    const get=u=>fetch(u).then(r=>r.ok?r.json():[]).catch(()=>[]).then(a=>Array.isArray(a)?a:[]);
    return this._db||(this._db=get('data/db-stations.json').then(a=>a.length?a:get(this.DB_COPY)).then(a=>{ if(!a.length) this._db=null; return a; }));
  },
  /* the DB station within 1 km of [lat, lon]: {eva, name}, or null */
  async dbStation(at){
    const [lat,lon]=at||[]; if(lat==null||lon==null) return null;
    const k=Math.cos(lat*Math.PI/180); let best=null, bd=1/111.2;   // 1 km, in degrees of latitude
    for(const s of await this.dbStations()){ const d=Math.hypot(s[1]-lat,(s[2]-lon)*k); if(d<bd){ bd=d; best=s; } }
    return best&&{eva:best[0],name:best[3]};
  },
  /* bahn.de search for this trip: both stations by DB number (names alone give an empty search), the time in German time,
     and the adults (r=, as in bahn.de's own links; without it bahn.de priced 1 adult, and Trip cost asks for everyone) */
  async dbLink(it,adults=1){
    const [a,b]=await Promise.all([this.dbStation(it.legs[0].fromAt),this.dbStation(it.legs[it.legs.length-1].toAt)]);
    if(!a||!b) return this.bookUrl(it);
    const de=new Date(it.dep).toLocaleString('sv-SE',{timeZone:'Europe/Berlin'}).replace(' ','T');   // "2026-12-06T11:03:00"
    return 'https://www.bahn.de/buchung/fahrplan/suche#'+new URLSearchParams({sts:'true',so:a.name,zo:b.name,
      soid:`A=1@O=${a.name}@L=${a.eva}@`,zoid:`A=1@O=${b.name}@L=${b.eva}@`,sot:'ST',zot:'ST',soei:a.eva,zoei:b.eva,hd:de,hza:'D',kl:'2',
      r:`13:16:KLASSENLOS:${Math.max(1,Math.min(9,+adults||1))}`}).toString().replace(/\+/g,'%20');   // %20 like bahn.de's own links
  },
};
/* a text box with a list of places while typing, like the airport boxes (bus and train pages).
   finder(q, signal) → [{name, country (2-letter code), kind?}]. o.anywhere: offer 🌍 Anywhere first.
   get() gives the picked place ({any:true} for Anywhere), or the best match for what was typed. */
const countryName=cc=>{ try{ return new Intl.DisplayNames(['en'],{type:'region'}).of(String(cc).toUpperCase())||cc; }catch(e){ return cc||''; } };
function placeBox(input,finder,o={}){
  const ANY={any:true,name:'Anywhere'};
  const label=p=>p.any?'🌍 Anywhere':p.name+(p.country?', '+countryName(p.country):'');
  const wrap=document.createElement('div'); wrap.className='ac-wrap'; input.parentNode.insertBefore(wrap,input); wrap.appendChild(input);
  const ul=document.createElement('ul'); ul.className='ac'; wrap.appendChild(ul);
  input.setAttribute('autocomplete','off');
  let items=[], itemsQ='', idx=-1, timer=null, ctl=null;   // itemsQ: the text the suggestions answer (a newer one may still be on its way)
  const isAny=v=>o.anywhere&&/^(🌍\s*)?(anywhere|her ?yer)$/i.test(v.trim());
  function draw(q){
    const list=(o.anywhere&&H.wantsAnywhere(q)?[ANY]:[]).concat(items);
    if(!list.length){ ul.innerHTML=`<li class="none">${q?'No match — try another spelling':'Type a city…'}</li>`; ul.classList.add('open'); H.fit(ul); return; }
    ul.innerHTML=list.map((p,i)=>p.any?`<li data-i="${i}" class="any"><span class="cd">🌍</span><span><b>Anywhere</b><small>${H.esc(o.anywhere)}</small></span></li>`
      :`<li data-i="${i}"><span class="cd">${H.flag(p.country)||'📍'}</span><span><b>${H.esc(p.name)}</b><small>${H.esc(countryName(p.country))}${p.kind?' · '+H.esc(p.kind):''}</small></span></li>`).join('');
    ul._list=list; idx=-1; ul.classList.add('open'); H.fit(ul);
  }
  function pick(i){ const p=ul._list&&ul._list[i]; if(!p) return; input.place=p; input.value=label(p); ul.classList.remove('open'); input.dispatchEvent(new Event('change',{bubbles:true})); }
  function find(){ const q=input.value===input.dataset.label?'':input.value; input.place=null;
    draw(q); clearTimeout(timer); if(!q||q.trim().length<2||isAny(q)) return;
    timer=setTimeout(async()=>{ if(ctl) ctl.abort(); ctl=new AbortController();
      try{ items=await finder(q,ctl.signal); itemsQ=q; if(document.activeElement===input) draw(q); }catch(e){} },220); }
  input.addEventListener('focus',()=>{ input.dataset.label=input.value; input.select(); items=[]; itemsQ=''; draw(''); });
  input.addEventListener('input',find);
  input.addEventListener('keydown',e=>{ if(!ul.classList.contains('open')) return; const lis=ul.querySelectorAll('li[data-i]');
    if(e.key==='ArrowDown'){ idx=Math.min(idx+1,lis.length-1); e.preventDefault(); }
    else if(e.key==='ArrowUp'){ idx=Math.max(idx-1,0); e.preventDefault(); }
    else if(e.key==='Enter'){ if(!lis.length||!(idx>=0||!input.place)) return;
      const first=ul._list&&ul._list[0];
      // the first row answers an older text ("Ber" while "Bergamo" is typed): no pick, the form looks the typed name up itself
      if(idx<0&&!(first&&first.any)&&itemsQ!==input.value){ ul.classList.remove('open'); return; }
      pick(idx<0?0:idx); e.preventDefault(); return; }
    else if(e.key==='Escape'){ ul.classList.remove('open'); return; } else return;
    lis.forEach((li,i)=>li.classList.toggle('hl',i===idx)); });
  ul.addEventListener('mousedown',e=>{ const li=e.target.closest('li[data-i]'); if(li){ e.preventDefault(); pick(+li.dataset.i); } });
  input.addEventListener('blur',()=>setTimeout(()=>ul.classList.remove('open'),150));
  return {
    set(p){ input.place=p||null; input.value=p?label(p):''; },
    async get(){ if(input.place) return input.place; const v=input.value.trim(); if(!v) return null; if(isAny(v)) return (input.place=ANY);
      const l=await finder(v).catch(()=>[]); input.place=l[0]||null; if(input.place) input.value=label(input.place); return input.place; },
  };
}
const hm=m=>`${Math.floor(m/60)}h ${String(m%60).padStart(2,'0')}m`;
