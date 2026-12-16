/* ============ Heybe — weather on the destination cards ============
   Free, no key, straight from the browser (Open-Meteo). For a trip that starts within 16 days: the real forecast
   for the stay days. Later: "typical" weather = the same dates in the last 3 years, averaged (measured, not a forecast).
   Few calls for every deal on screen (many places per call); kept on this device (typical weather 30 days, a forecast
   3 hours), so a reload asks nothing again. A refused call (Open-Meteo's 429 "too many requests") is asked again after a minute.
   Beach places also get the sea temperature (Open-Meteo Marine): the forecast for the next days, later the same 3-year average. */
const WX = {
  FC:'https://api.open-meteo.com/v1/forecast', ARCHIVE:'https://archive-api.open-meteo.com/v1/archive',
  YEARS:3,                                    // typical = average of this many past years
  HORIZON:15,                                 // forecast covers today + 15 days
  CHUNK:40,                                   // places per call
  cache:new Map(),                            // 'f|BJV|2026-11-25' -> {t, c} (forecast) or 'c|…' -> {t, p, cl} (typical, averaged)
  tried:new Set(),                            // same keys: asked (or being asked), so a gap is not asked again; a failed call is
  at:new Map(),                               // key -> when it was fetched, for the device copy
  TTL:{f:3*3600e3,c:30*864e5,m:12*3600e3,y:30*864e5},   // how long a saved day stays good (m, y: the sea, forecast and typical)
  MAX:4000,                                   // saved days at most (the newest)
  pauseUntil:0,                               // after a failed call: no new calls before this time
  MARINE:'https://marine-api.open-meteo.com/v1/marine',
  SEA_HORIZON:7,                              // the sea forecast is shorter: today + 7 days
  flying:{air:new Set(),sea:new Set()},       // calls on their way: other cards that need the same days wait for them
  seaPause:0,                                 // like pauseUntil, for the sea calls (they never hold up the weather)
  /* airports of places people go to for the beach; a city that is only near the sea (Rome, Hamburg) is left out.
     Each one was checked: the service has sea data next to it */
  SEA:new Set(('AYT GZP BJV DLM ADB EDO ECN LCA PFO TLV '+                                              // Türkiye, Cyprus, Israel
    'HER CHQ JSH JTR JMK RHO KGS CFU ZTH EFL PVK KLX SKG ATH SMI JSI PAS JNX KVA VOL MJT JKH AOK '+     // Greece
    'PMI IBZ MAH ALC AGP VLC BCN REU LEI XRY GRO TFS TFN LPA ACE FUE SPC FAO FNC PXO '+                 // Spain, Portugal
    'CAG OLB AHO PMO CTA TPS NAP BRI BDS SUF CRV PSR RMI LMP PNL CIY MLA '+                             // Italy, Malta
    'NCE MRS TLN MPL BZR AJA BIA FSC CLY SPU DBV ZAD PUY RJK TIV TIA VAR BOJ '+                         // France, Adriatic, Black Sea
    'HRG SSH RMF DJE MIR NBE TUN AQJ SID BVC RAI DXB AUH RKT SHJ DOH MCT SLL MLE ZNZ MBA MRU SEZ '+     // Africa, Gulf, Indian Ocean
    'HKT KBV USM DPS LGK CEB CMB GOI CUN PUJ MBJ BGI AUA CUR HAV VRA NAS MIA HNL OGG SJU SXM').split(' ')),   // Asia, Caribbean, USA
  _ready:false,
  /* bring back what an earlier visit saved, dropping what has gone stale */
  ready(){
    if(this._ready) return; this._ready=true;
    const now=Date.now(), all=H.load('wx',{});
    Object.entries(all||{}).forEach(([k,v])=>{ const ttl=this.TTL[k[0]]; if(ttl&&Array.isArray(v)&&now-v[0]<ttl&&!this.cache.has(k)){ this.cache.set(k,v[1]); this.at.set(k,v[0]); } });
  },
  put(k,v){ this.cache.set(k,v); this.at.set(k,Date.now()); },
  persist(){
    const now=Date.now(), keep=[...this.at].filter(([k,t])=>now-t<this.TTL[k[0]]).sort((a,b)=>b[1]-a[1]).slice(0,this.MAX);
    H.save('wx',Object.fromEntries(keep.map(([k,t])=>[k,[t,this.cache.get(k)]])));
  },

  /* the stay days that count: dep up to the day before ret, at least 3 and at most 7 */
  stayDays(dep,ret){
    const a=H.parse(dep), n=ret?Math.round((H.parse(ret)-a)/864e5):0, k=Math.min(7,Math.max(3,n));
    return Array.from({length:k},(_,i)=>H.fmt(H.add(a,i)));
  },
  /* forecast ('f') when the trip starts inside the horizon (later days dropped), else typical ('c'); null if past */
  plan(dep,ret,today=H.fmt(new Date())){
    if(!dep||dep<today) return null;
    const last=H.fmt(H.add(H.parse(today),this.HORIZON)), days=this.stayDays(dep,ret);
    return dep<=last?{mode:'f',days:days.filter(d=>d<=last)}:{mode:'c',days};
  },
  icon(x){
    if(x.c!=null){ const c=x.c;
      return c<=1?'☀️':c===2?'⛅':c===3?'☁️':c<=48?'🌫️':c<=67||(c>=80&&c<=82)?'🌧️':c<=77||c===85||c===86?'🌨️':'⛈️'; }
    return x.p>=5?'🌧️':x.p>=1?'🌦️':x.cl>=70?'☁️':x.cl>=30?'⛅':'☀️';
  },
  /* {t: average high, i: most common icon, typ} once every counted day is loaded, else null */
  summary(code,dep,ret,today){
    const pl=this.plan(dep,ret,today); if(!pl||!pl.days.length) return null;
    this.ready();
    const rows=pl.days.map(d=>this.cache.get(pl.mode+'|'+code+'|'+d));
    if(rows.some(r=>!r||r.t==null)) return null;
    const n={}; rows.forEach(r=>{ const i=this.icon(r); n[i]=(n[i]||0)+1; });
    return {t:Math.round(rows.reduce((s,r)=>s+r.t,0)/rows.length),i:Object.keys(n).sort((a,b)=>n[b]-n[a])[0],typ:pl.mode==='c'};
  },
  /* sea days: forecast ('m') when the trip starts inside its horizon, else typical ('y'); null if past or not a beach place */
  seaPlan(code,dep,ret,today=H.fmt(new Date())){
    if(!this.SEA.has(code)||!dep||dep<today) return null;
    const last=H.fmt(H.add(H.parse(today),this.SEA_HORIZON)), days=this.stayDays(dep,ret);
    return dep<=last?{mode:'m',days:days.filter(d=>d<=last)}:{mode:'y',days};
  },
  /* {t: average sea temperature, typ}; the sea changes slowly, so one known day is enough */
  sea(code,dep,ret,today){
    const pl=this.seaPlan(code,dep,ret,today); if(!pl) return null;
    this.ready();
    const v=pl.days.map(d=>this.cache.get(pl.mode+'|'+code+'|'+d)).filter(x=>x&&x.t!=null);
    return v.length?{t:Math.round(v.reduce((s,x)=>s+x.t,0)/v.length),typ:pl.mode==='y'}:null;
  },
  /* s: the weather, sea: the sea temperature; either can be missing (inland, or that service did not answer) */
  inner(s,sea){ return [s&&`${s.i} ${s.typ?'~':''}${s.t}°C${s.typ?' <small>typical</small>':''}`,
    sea&&`<span class="sea">${s?'· ':''}🌊 ${sea.typ?'~':''}${sea.t}°C</span>`].filter(Boolean).join(' '); },
  title(s,sea){ return [s&&(s.typ?'Typical weather: these dates in the last 3 years, averaged (not a forecast)':'Forecast: average high over your stay'),
    sea&&`🌊 Sea temperature${sea.typ?': typical for these dates':' forecast'}`,'Open-Meteo'].filter(Boolean).join(' · '); },
  /* the badge for a deal: filled when loaded, else an empty slot that fill() completes; nothing without coordinates */
  badge(d,today){
    const a=AP.byCode(d.dest); if(!a||a.lat==null||!this.plan(d.dep,d.ret,today)) return '';
    const s=this.summary(d.dest,d.dep,d.ret,today), sea=this.sea(d.dest,d.dep,d.ret,today), key=H.esc(`${d.dest}|${d.dep}|${d.ret||''}`);
    return s||sea?`<span class="wx" data-wx="${key}" title="${H.esc(this.title(s,sea))}">${this.inner(s,sea)}</span>`:`<span class="wx" data-wx="${key}"></span>`;
  },
  /* fetch what the deals need: one forecast call and YEARS archive calls (per CHUNK places), quiet on failure */
  async load(deals,today=H.fmt(new Date())){
    this.ready();
    if(Date.now()<this.pauseUntil) return;              // refused a moment ago: ask again later
    const need={f:new Map(),c:new Map()};                 // mode -> code -> [days]
    (deals||[]).forEach(d=>{ const a=AP.byCode(d.dest), pl=a&&a.lat!=null&&this.plan(d.dep,d.ret,today); if(!pl) return;
      const m=need[pl.mode], days=pl.days.filter(x=>!this.tried.has(pl.mode+'|'+d.dest+'|'+x)); if(!days.length) return;
      m.set(d.dest,[...(m.get(d.dest)||[]),...days]); });
    const jobs=[];
    for(const mode of ['f','c']){ const codes=[...need[mode].keys()];
      for(let i=0;i<codes.length;i+=this.CHUNK) jobs.push(this.fetchSet(mode,codes.slice(i,i+this.CHUNK),need[mode],today)); }
    await this.land('air',jobs);
    if(jobs.length) this.persist();
  },
  /* wait for these calls and for the same kind already on its way */
  async land(kind,jobs){
    const on=this.flying[kind];
    jobs.forEach(j=>{ on.add(j); const off=()=>on.delete(j); j.then(off,off); });
    await Promise.all([...on]);
  },
  /* one call for many places -> one answer per place, or null when it failed */
  async get(url,codes,q){
    const aps=codes.map(c=>AP.byCode(c)), at={latitude:aps.map(a=>a.lat).join(','),longitude:aps.map(a=>a.lon).join(',')};
    try{ const r=await NET.json(url+'?'+new URLSearchParams({...at,...q}),{},20000);
      return r.ok&&r.data?(Array.isArray(r.data)?r.data:[r.data]):null; }catch(e){ return null; }
  },
  /* the past windows that stand for from..to: the same dates 1..YEARS years before the latest past year */
  past(from,to,today){
    const back=H.parse(from).getFullYear()-H.parse(today).getFullYear()+1;
    const shift=(d,k)=>{ const x=H.parse(d); x.setFullYear(x.getFullYear()-k); return H.fmt(x); };
    return Array.from({length:this.YEARS},(_,i)=>({start_date:shift(from,back+i),end_date:shift(to,back+i)}));
  },
  async fetchSet(mode,codes,need,today=H.fmt(new Date())){
    const all=codes.flatMap(c=>need.get(c)).sort(), from=all[0], to=all[all.length-1];
    const keys=codes.flatMap(c=>need.get(c).map(d=>mode+'|'+c+'|'+d));
    keys.forEach(k=>this.tried.add(k));
    // failed (refused, offline, timed out): forget that these were asked, and wait a minute before asking again
    const failed=()=>{ keys.forEach(k=>this.tried.delete(k)); this.pauseUntil=Date.now()+60e3; };
    const get=(url,q)=>this.get(url,codes,q);
    if(mode==='f'){
      const list=await get(this.FC,{start_date:from,end_date:to,daily:'temperature_2m_max,weather_code',timezone:'auto'}); if(!list) return failed();
      list.forEach((x,i)=>{ const dl=x&&x.daily, code=codes[i]; if(!dl||!code) return;
        (dl.time||[]).forEach((d,j)=>{ const t=dl.temperature_2m_max&&dl.temperature_2m_max[j]; if(t!=null) this.put('f|'+code+'|'+d,{t,c:(dl.weather_code||[])[j]}); }); });
      return;
    }
    /* typical: the same window 1..YEARS years before the latest past year, day j of each year -> trip day j */
    const years=await Promise.all(this.past(from,to,today).map(w=>get(this.ARCHIVE,{...w,daily:'temperature_2m_max,precipitation_sum,cloud_cover_mean'})));
    if(years.some(l=>!l)) return failed();               // an average of fewer years would not be "typical"
    const sum=new Map();                                  // key -> {t, p, cl, n}
    years.forEach(list=>(list||[]).forEach((x,i)=>{ const dl=x&&x.daily, code=codes[i]; if(!dl||!code) return;
      (dl.time||[]).forEach((_,j)=>{ const t=dl.temperature_2m_max&&dl.temperature_2m_max[j]; if(t==null) return;
        const k='c|'+code+'|'+H.fmt(H.add(H.parse(from),j)), o=sum.get(k)||{t:0,p:0,cl:0,n:0};
        o.t+=t; o.p+=(dl.precipitation_sum||[])[j]||0; o.cl+=(dl.cloud_cover_mean||[])[j]||0; o.n++; sum.set(k,o); }); }));
    sum.forEach((o,k)=>this.put(k,{t:o.t/o.n,p:o.p/o.n,cl:o.cl/o.n}));
  },
  /* the sea at the beach places among the deals: one forecast call and YEARS calls for past years (per CHUNK places), quiet on failure */
  async loadSea(deals,today=H.fmt(new Date())){
    this.ready();
    if(Date.now()<this.seaPause) return;
    const need={m:new Map(),y:new Map()};
    (deals||[]).forEach(d=>{ const a=AP.byCode(d.dest), pl=a&&a.lat!=null&&this.seaPlan(d.dest,d.dep,d.ret,today); if(!pl) return;
      const days=pl.days.filter(x=>!this.tried.has(pl.mode+'|'+d.dest+'|'+x)&&!this.cache.has(pl.mode+'|'+d.dest+'|'+x));
      if(days.length) need[pl.mode].set(d.dest,[...(need[pl.mode].get(d.dest)||[]),...days]); });
    const jobs=[];
    for(const mode of ['m','y']){ const codes=[...need[mode].keys()];
      for(let i=0;i<codes.length;i+=this.CHUNK) jobs.push(this.fetchSea(mode,codes.slice(i,i+this.CHUNK),need[mode],today)); }
    await this.land('sea',jobs);
    if(jobs.length) this.persist();
  },
  async fetchSea(mode,codes,need,today){
    const all=codes.flatMap(c=>need.get(c)).sort(), from=all[0], to=all[all.length-1];
    const keys=codes.flatMap(c=>need.get(c).map(d=>mode+'|'+c+'|'+d));
    keys.forEach(k=>this.tried.add(k));
    const wins=mode==='m'?[{start_date:from,end_date:to}]:this.past(from,to,today);
    const lists=await Promise.all(wins.map(w=>this.get(this.MARINE,codes,{...w,daily:'sea_surface_temperature_max',timezone:'auto'})));
    if(lists.some(l=>!l)){ keys.forEach(k=>this.tried.delete(k)); this.seaPause=Date.now()+60e3; return; }
    const sum=new Map();                                  // key -> {t, n}; day j of each window -> trip day j
    lists.forEach(list=>list.forEach((x,i)=>{ const dl=x&&x.daily, code=codes[i]; if(!dl||!code) return;
      (dl.time||[]).forEach((_,j)=>{ const t=(dl.sea_surface_temperature_max||[])[j]; if(t==null) return;
        const k=mode+'|'+code+'|'+H.fmt(H.add(H.parse(from),j)), o=sum.get(k)||{t:0,n:0}; o.t+=t; o.n++; sum.set(k,o); }); }));
    sum.forEach((o,k)=>this.put(k,{t:o.t/o.n}));
  },
  /* load for the deals, then complete the badges under root: the weather first, the sea when it arrives */
  async fill(root,deals){
    const paint=withSea=>{ if(root) root.querySelectorAll('[data-wx]').forEach(el=>{ const [c,dep,ret]=el.dataset.wx.split('|'), s=this.summary(c,dep,ret||null);
      const sea=withSea&&this.sea(c,dep,ret||null), k=JSON.stringify([s,sea]);
      if((s||sea)&&el._wx!==k){ el._wx=k; el.innerHTML=this.inner(s,sea); el.title=this.title(s,sea); } }); };
    const sea=this.loadSea(deals);
    await this.load(deals); paint(false);
    await sea; paint(true);
  },
};
