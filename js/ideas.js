/* ============ Heybe — Travel ideas: the 6 best round trips in the next 30 days ============
   Ryanair (live) + all airlines live from Google Flights Explore (weekend trips, when the local server has a SerpApi key).
   Cheapest first, but one place per country first, so the list is varied (e.g. Morocco, Lebanon, Spain). */
const IDEAS = {
  KEY:'ideas.from', DAYS:30, MIN_N:2, MAX_N:7, COUNT:6,
  from(){ const c=H.load(this.KEY,'NUE'); const a=AP.byCode(c); return a&&!a.isCountry?c:'NUE'; },
  setFrom(c){ H.save(this.KEY,c); },
  /* the search window: leave from tomorrow, be back within 30 days */
  window(today){
    const t=new Date(today||Date.now()); t.setHours(0,0,0,0);
    return {outFrom:H.fmt(H.add(t,1)),outTo:H.fmt(H.add(t,this.DAYS-this.MIN_N)),inFrom:H.fmt(H.add(t,1+this.MIN_N)),inTo:H.fmt(H.add(t,this.DAYS))};
  },
  nights(x){ return H.diff(H.parse(String(x.outDep).slice(0,10)),H.parse(String(x.inDep).slice(0,10))); },
  /* deals → the best `n`: valid round trips abroad, cheapest per city, at most one per country
     (a second city of a country only when there are not enough countries) */
  pick(deals,fromCode,n=this.COUNT){
    const home=(AP.byCode(fromCode)||{}).cc, best=new Map();
    deals.forEach(d=>{
      if(!d||!d.dest||!d.inDep||!(d.pp>0)) return;
      const a=AP.byCode(d.dest), cc=a&&a.cc; if(!cc||cc===home) return;
      const nn=this.nights(d); if(!(nn>=this.MIN_N&&nn<=this.MAX_N)) return;
      const city=(a.city||d.destCity||d.dest), k=cc+'|'+city.toLowerCase(), c=best.get(k);
      if(!c||d.pp<c.pp) best.set(k,{...d,cc,destCity:city,country:a.country,nights:nn});
    });
    const sorted=[...best.values()].sort((x,y)=>x.pp-y.pp), out=[], seen=new Set();
    for(const d of sorted){ if(out.length>=n) break; if(!seen.has(d.cc)){ seen.add(d.cc); out.push(d); } }
    for(const d of sorted){ if(out.length>=n) break; if(!out.includes(d)&&out.filter(x=>x.cc===d.cc).length<2) out.push(d); }
    return out.sort((x,y)=>x.pp-y.pp);
  },
  /* Google's weekend trips in the month the window mostly covers, kept only when they fall inside the window */
  async google(fromCode,w,cur,signal){
    if(!await EXPLORE.available()) return [];
    const mid=H.add(H.parse(w.outFrom),Math.floor(this.DAYS/2));
    const list=await EXPLORE.deals({from:fromCode,month:mid.getMonth()+1,dur:1,currency:cur,signal});
    return list.filter(x=>x.inDep&&x.outDep>=w.outFrom&&x.outDep<=w.outTo&&x.inDep<=w.inTo);
  },
  async find(fromCode,signal){
    const w=this.window(), cur=H.trip().currency||'EUR', q={from:fromCode,...w,minN:this.MIN_N,maxN:this.MAX_N,currency:cur,signal};
    const [ry,tp,g]=await Promise.all([
      RYANAIR.roundTrips(q).then(r=>r.map(x=>({...x,src:'ryanair',airline:'FR'}))).catch(()=>null),
      TP.available().then(ok=>ok?TP.roundTrips(q):[]).catch(()=>null),
      this.google(fromCode,w,cur,signal).catch(()=>null) ]);
    NET.check(signal);
    if(ry===null&&tp===null&&g===null) throw new Error('Could not load prices');
    return this.pick([...(ry||[]),...(tp||[]),...(g||[])],fromCode);
  },
  /* a city photo from Wikipedia (empty when there is none) */
  _img:new Map(),
  img(city){
    if(!this._img.has(city)) this._img.set(city,NET.json('https://en.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(city.replace(/ /g,'_')),{},8000)
      .then(r=>(r.ok&&r.data&&r.data.thumbnail&&r.data.thumbnail.source)||'').catch(()=>''));
    return this._img.get(city);
  },
  flightsUrl(d){ return 'index.html?'+new URLSearchParams({from:d.origin,to:d.dest,start:String(d.outDep).slice(0,10),end:String(d.inDep).slice(0,10),trip:'rt'}); },
};

/* ---------- page ---------- */
document.addEventListener('DOMContentLoaded',()=>{
  const root=document.getElementById('ideas'); if(!root) return;
  const f=document.getElementById('ideaFrom'), info=document.getElementById('ideaInfo');
  const dShort=iso=>H.nice(H.parse(String(iso).slice(0,10)));
  const card=(d,i)=>`<article class="st-card idea-card">
      <div class="st-img" data-city="${H.esc(d.destCity)}"><span class="st-type">${i===0?'🔥 Best deal':'#'+(i+1)}</span></div>
      <div class="st-body">
        <b class="st-name">${H.flag(d.cc)} ${H.esc(d.destCity)}</b><div class="s">${H.esc(d.country)}</div>
        <div class="st-price"><b>${H.money(d.pp,d.cur)}</b><span>round trip, per person</span></div>
        <div class="s">${dShort(d.outDep)} → ${dShort(d.inDep)} · ${d.nights} nights</div>
        <div class="row idea-foot">${H.alLogo(d.airline||H.carrier(d.outFlight),true)}<span class="spacer"></span>
          <a class="btn primary sm" href="${H.esc(IDEAS.flightsUrl(d))}">See flights →</a></div>
      </div></article>`;
  async function load(){
    const from=IDEAS.from(), signal=NET.begin('ideas'), w=IDEAS.window();
    info.textContent=`From ${H.cityOf(from)}, leaving ${H.short(H.parse(w.outFrom))} – back by ${H.short(H.parse(w.inTo))}, ${IDEAS.MIN_N}–${IDEAS.MAX_N} nights.`;
    root.innerHTML=`<div class="loading" style="grid-column:1/-1">Looking for the best deals from ${H.esc(H.cityOf(from))}…</div>`;
    try{
      const list=await IDEAS.find(from,signal);
      root.innerHTML=list.length?list.map(card).join('')
        :`<div class="empty" style="grid-column:1/-1">No round trips found from ${H.esc(H.cityOf(from))} in the next 30 days. Try a bigger airport nearby.</div>`;
      root.querySelectorAll('[data-city]').forEach(el=>IDEAS.img(el.dataset.city).then(src=>{ if(src) el.style.backgroundImage=`url("${src.replace(/"/g,'%22')}"),linear-gradient(135deg,var(--lagoon),var(--sun-l))`; }));
    }catch(e){
      if(signal.aborted) return;
      root.innerHTML=`<div class="empty" style="grid-column:1/-1">${H.esc(e.message)}. <a href="#" data-retry>Try again</a></div>`;
      root.querySelector('[data-retry]').onclick=ev=>{ ev.preventDefault(); load(); };
    }
  }
  setAirport(f.from,IDEAS.from());
  f.onsubmit=e=>{ e.preventDefault(); const c=H.codeOf(f.from), a=AP.byCode(c);
    if(!a||a.isCountry){ H.toast('Pick one airport, e.g. Nürnberg'); return; }
    IDEAS.setFrom(c); setAirport(f.from,c); load(); };
  load();
});
