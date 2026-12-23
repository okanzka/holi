/* ============ Heybe — Travel ideas: the 6 best round trips in the chosen days (default: the next 30) ============
   Ryanair (live) + every airline live from Kiwi.com (free); Google Flights Explore (weekend trips, local server with a SerpApi key)
   only when Kiwi does not answer.
   Cheapest first, but one place per country first, so the list is varied (e.g. Morocco, Lebanon, Spain). */
const IDEAS = {
  KEY:'ideas.from', WHEN_KEY:'ideas.when', STAY_KEY:'ideas.stay', DAYS:30, MIN_N:2, MAX_N:7, LONG_N:14, COUNT:6, AHEAD:365,
  /* the shortest stay to show, in nights (the "Nights" chips; 1 = any length); 2 by default, so 1-night hops are left out */
  STAYS:[1,2,3,4,5,7],
  stay(){ const n=+H.load(this.STAY_KEY,2); return this.STAYS.includes(n)?n:2; },
  setStay(n){ H.save(this.STAY_KEY,n); },
  /* when to travel: leave and be back between these days from today; '30' is the default (2–7 nights), the others take any length */
  WHEN:{'30':[1,30],'7':[1,7],'7-15':[7,15],'15-30':[15,30]},
  preset(k){ return Object.prototype.hasOwnProperty.call(this.WHEN,k)?this.WHEN[k]:null; },
  from(){ const c=H.load(this.KEY,'NUE'); const a=AP.byCode(c); return a&&!a.isCountry?c:'NUE'; },
  setFrom(c){ H.save(this.KEY,c); },
  /* the saved choice: {k:'30'|'7'|'7-15'|'15-30'} or {k:'dates',start,end} */
  when(){ const w=H.load(this.WHEN_KEY,null), k=w&&typeof w==='object'?w.k:null;
    return k==='dates'?{k,start:String(w.start||''),end:String(w.end||'')}:this.preset(k)?{k}:{k:'30'}; },
  setWhen(w){ H.save(this.WHEN_KEY,w); },
  /* the saved choice as it stands today: own dates that are over give the default, begun ones count from tomorrow */
  current(today){
    const w=this.when(); if(w.k!=='dates') return w;
    const t=new Date(today||Date.now()); t.setHours(0,0,0,0); const r=this.range(t,w);
    return r?{k:'dates',start:H.fmt(r[0]),end:H.fmt(r[1])}:{k:'30'};
  },
  /* own dates: '' when fine, else what to fix */
  checkDates(start,end,today){
    const a=H.parse(start), b=H.parse(end), t=new Date(today||Date.now()); t.setHours(0,0,0,0);
    if(!a||!b||isNaN(a)||isNaN(b)) return 'Pick both dates';
    if(a<H.add(t,1)) return 'Leave from tomorrow on';
    if(b<=a) return 'Come back after the day you leave';
    if(H.diff(a,b)>this.DAYS) return 'Pick at most 30 days';
    if(H.diff(t,b)>this.AHEAD) return 'Pick dates within a year';
    return '';
  },
  /* the chosen days as [first, last], or null for the default; saved dates that have begun count from tomorrow */
  range(t,when){
    const k=when&&when.k;
    if(k==='dates'){
      let a=H.parse(when.start); const b=H.parse(when.end), tmr=H.add(t,1);
      if(!a||!b||isNaN(a)||isNaN(b)) return null;
      if(a<tmr) a=tmr;
      const n=H.diff(a,b); return n>=1&&n<=this.DAYS?[a,b]:null;
    }
    const p=k!=='30'&&this.preset(k); return p?[H.add(t,p[0]),H.add(t,p[1])]:null;
  },
  /* the search window: leave on or after the first day, be back by the last.
     stay = the shortest stay in nights (left out: 2–7 nights for the next 30 days, any length for the other choices) */
  window(today,when,stay){
    const t=new Date(today||Date.now()); t.setHours(0,0,0,0);
    const r=this.range(t,when), span=(a,b,minN,maxN)=>({outFrom:H.fmt(a),outTo:H.fmt(H.add(b,-minN)),inFrom:H.fmt(H.add(a,minN)),inTo:H.fmt(b),minN,maxN});
    if(r) return span(r[0],r[1],stay||1,H.diff(r[0],r[1]));
    const minN=stay||this.MIN_N;                                  // a week or more: up to two weeks instead of 7 nights
    return span(H.add(t,1),H.add(t,this.DAYS),minN,minN>=this.MAX_N?this.LONG_N:this.MAX_N);
  },
  /* the chosen days are shorter than the shortest stay: nothing to search */
  tooShort(w){ return w.minN>w.maxN; },
  describe(w){ const full=H.diff(H.parse(w.outFrom),H.parse(w.inTo));
    return `leaving ${H.short(H.parse(w.outFrom))} – back by ${H.short(H.parse(w.inTo))}, `+
      (w.maxN>=full?(w.minN>1?`${w.minN}+ nights`:'any length'):w.minN===w.maxN?`${w.minN} nights`:`${w.minN}–${w.maxN} nights`); },
  nights(x){ return H.diff(H.parse(String(x.outDep).slice(0,10)),H.parse(String(x.inDep).slice(0,10))); },
  /* deals → the best `n`: valid round trips abroad inside the window w, cheapest per city, at most one per country
     (a second city of a country only when there are not enough countries) */
  pick(deals,fromCode,w,n=this.COUNT){
    const home=(AP.byCode(fromCode)||{}).cc, best=new Map(), minN=w?w.minN:this.MIN_N, maxN=w?w.maxN:this.MAX_N;
    deals.forEach(d=>{
      if(!d||!d.dest||!d.inDep||!(d.pp>0)) return;
      if(w&&!(String(d.outDep).slice(0,10)>=w.outFrom&&String(d.inDep).slice(0,10)<=w.inTo)) return;
      const a=AP.byCode(d.dest), cc=a&&a.cc; if(!cc||cc===home) return;
      const nn=this.nights(d); if(!(nn>=minN&&nn<=maxN)) return;
      const city=(a.city||d.destCity||d.dest), k=cc+'|'+city.toLowerCase(), c=best.get(k);
      if(!c||d.pp<c.pp) best.set(k,{...d,cc,destCity:city,country:a.country,nights:nn});
    });
    const sorted=[...best.values()].sort((x,y)=>x.pp-y.pp), out=[], seen=new Set();
    for(const d of sorted){ if(out.length>=n) break; if(!seen.has(d.cc)){ seen.add(d.cc); out.push(d); } }
    for(const d of sorted){ if(out.length>=n) break; if(!out.includes(d)&&out.filter(x=>x.cc===d.cc).length<2) out.push(d); }
    return out.sort((x,y)=>x.pp-y.pp);
  },
  /* Google's weekend trips in the month the window mostly covers (one search), kept only when they fall inside the window */
  _g:{},   // Google's answers of this visit: a tab coming back reuses them for an hour instead of a new SerpApi search
  async google(fromCode,w,cur,signal,auto){
    if(!await EXPLORE.available()) return [];
    const a=H.parse(w.outFrom), mid=H.add(a,Math.floor(H.diff(a,H.parse(w.inTo))/2)), day=x=>String(x).slice(0,10);
    const dur=w.minN>=4?2:1;                                      // 4+ nights: one-week trips instead of weekends
    if(dur===2&&w.maxN<7) return [];                              // one-week trips cannot fit: no search spent
    const k=[fromCode,mid.getMonth()+1,dur,cur].join('|'), hit=this._g[k];
    let list;
    if(hit&&Date.now()-hit.at<3600e3) list=hit.list;
    else if(auto) return [];                                      // an automatic refresh never spends a search
    else { list=await EXPLORE.deals({from:fromCode,month:mid.getMonth()+1,dur,currency:cur,signal}); this._g[k]={at:Date.now(),list}; }
    return list.filter(x=>x.inDep&&day(x.outDep)>=w.outFrom&&day(x.outDep)<=w.outTo&&day(x.inDep)<=w.inTo);
  },
  async find(fromCode,w,signal,auto){
    if(this.tooShort(w)) return [];
    const cur=H.trip().currency||'EUR', q={from:fromCode,...w,currency:cur,signal};
    const soft=p=>p.catch(e=>{ if(/cancelled/.test(e&&e.message)) throw e; return null; });
    const kiwi=c=>soft(KIWI.anywhere({...w,from:[fromCode],to:null,currency:c,signal}));
    let [ry,tp,kw]=await Promise.all([
      RYANAIR.roundTrips(q).then(r=>r.map(x=>({...x,src:'ryanair',airline:'FR'}))).catch(()=>null),
      TP.available().then(ok=>ok?TP.roundTrips(q):[]).catch(()=>null),
      kiwi(cur) ]);
    // Ryanair has no prices in some currencies (TRY): it answers in EUR, so the others are asked in the same currency and the prices compare
    const c=(ry&&ry[0]&&ry[0].cur)||cur;
    if(c!==cur&&kw) kw=await kiwi(c);
    const kiwiOk=!!(kw&&kw.length);
    if(ry) kw=(kw||[]).filter(d=>!(d.carriers||[]).every(x=>H.RY.includes(x)));   // Ryanair answered: its own live price, not a resold one
    // Google Flights Explore (250 searches a month) only when Kiwi found nothing
    const g=kiwiOk?[]:await this.google(fromCode,w,c,signal,auto).catch(()=>null);
    NET.check(signal);
    const list=this.pick([...(ry||[]),...(tp||[]),...(kw||[]),...(g||[])],fromCode,w);
    if(!list.length&&ry===null) throw new Error('Could not load prices');   // Ryanair, the main source, failed: "nothing found" would be wrong
    return list;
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
        <div class="s">${dShort(d.outDep)} → ${dShort(d.inDep)} · ${d.nights} night${d.nights===1?'':'s'}</div>
        <div class="row idea-foot">${H.alLogo(d.airline||H.carrier(d.outFlight),true)}<span class="spacer"></span>
          <a class="btn primary sm" href="${H.esc(IDEAS.flightsUrl(d))}">See flights →</a></div>
      </div></article>`;
  let searchedAt=0;
  async function load(auto){
    searchedAt=Date.now();
    const from=IDEAS.from(), signal=NET.begin('ideas'), w=IDEAS.window(null,IDEAS.current(),IDEAS.stay());
    info.textContent=`From ${H.cityOf(from)}, ${IDEAS.describe(w)}.`;
    if(IDEAS.tooShort(w)){ NET.cancel('ideas');
      root.innerHTML=`<div class="empty" style="grid-column:1/-1">These days are too short for a stay of ${w.minN}+ nights. Pick fewer nights or other days.</div>`; return; }
    root.innerHTML=`<div class="loading" style="grid-column:1/-1">Looking for the best deals from ${H.esc(H.cityOf(from))}…</div>`;
    try{
      const list=await IDEAS.find(from,w,signal,auto);
      root.innerHTML=list.length?list.map(card).join('')
        :`<div class="empty" style="grid-column:1/-1">No round trips${w.minN>1?` of ${w.minN}+ nights`:''} found from ${H.esc(H.cityOf(from))} between ${H.short(H.parse(w.outFrom))} and ${H.short(H.parse(w.inTo))}. Try ${w.minN>1?'fewer nights, ':''}other days or a bigger airport nearby.</div>`;
      root.querySelectorAll('[data-city]').forEach(el=>IDEAS.img(el.dataset.city).then(src=>{ if(src) el.style.backgroundImage=`url("${src.replace(/"/g,'%22')}"),linear-gradient(135deg,var(--lagoon),var(--sun-l))`; }));
    }catch(e){
      if(signal.aborted) return;
      root.innerHTML=`<div class="empty" style="grid-column:1/-1">${H.esc(e.message)}. <a href="#" data-retry>Try again</a></div>`;
      root.querySelector('[data-retry]').onclick=ev=>{ ev.preventDefault(); load(); };
    }
  }
  /* when to travel: a quick choice searches at once; own dates search as soon as both are fine */
  const chips=[...f.querySelectorAll('[data-when]')], dates=f.querySelector('.idea-dates');
  let mode=IDEAS.current().k;
  const show=()=>{ chips.forEach(b=>{ const on=b.dataset.when===mode; b.classList.toggle('on',on); b.setAttribute('aria-pressed',on); }); dates.hidden=mode!=='dates'; };
  const limits=()=>{ const t=new Date(); t.setHours(0,0,0,0); const last=H.add(t,IDEAS.AHEAD), s=H.parse(f.start.value), ok=s&&!isNaN(s);
    f.start.min=H.fmt(H.add(t,1)); f.start.max=H.fmt(H.add(last,-1));
    f.end.min=H.fmt(ok?H.add(s,1):H.add(t,2)); f.end.max=H.fmt(ok&&H.add(s,IDEAS.DAYS)<last?H.add(s,IDEAS.DAYS):last); };
  function go(quiet){
    const c=H.codeOf(f.from), a=AP.byCode(c);
    if(!a||a.isCountry){ if(!quiet) H.toast('Pick one airport, e.g. Nürnberg'); return; }
    let w={k:mode};
    if(mode==='dates'){ const err=IDEAS.checkDates(f.start.value,f.end.value); if(err){ if(!quiet) H.toast(err); return; } w={k:'dates',start:f.start.value,end:f.end.value}; }
    IDEAS.setFrom(c); IDEAS.setWhen(w); setAirport(f.from,c); load();
  }
  { const cur=IDEAS.current(); if(cur.k==='dates'){ f.start.value=cur.start; f.end.value=cur.end; } }
  chips.forEach(b=>b.onclick=()=>{ mode=b.dataset.when; show();
    if(mode!=='dates') return go();
    limits(); if(!IDEAS.checkDates(f.start.value,f.end.value)) go(true); else (f.start.value?f.end:f.start).focus(); });
  f.start.onchange=()=>{ limits(); const s=H.parse(f.start.value), e=H.parse(f.end.value);   // an end that no longer fits is cleared
    if(s&&e&&!(H.diff(s,e)>=1&&H.diff(s,e)<=IDEAS.DAYS)) f.end.value=''; go(true); };
  f.end.onchange=()=>go(true);
  /* the shortest stay: a tap searches again */
  const stays=[...f.querySelectorAll('[data-stay]')];
  const showStay=()=>{ const n=IDEAS.stay(); stays.forEach(b=>{ const on=+b.dataset.stay===n; b.classList.toggle('on',on); b.setAttribute('aria-pressed',on); }); };
  stays.forEach(b=>b.onclick=()=>{ IDEAS.setStay(+b.dataset.stay); showStay(); go(); });
  setAirport(f.from,IDEAS.from()); show(); showStay(); limits();
  f.onsubmit=e=>{ e.preventDefault(); go(); };
  // a tab left open (phone, home-screen app) showed old fares and an old window as live: back after 10 minutes, asked again
  const again=()=>{ if(document.visibilityState==='hidden'||!searchedAt||Date.now()-searchedAt<=10*60e3) return; load(true); };
  document.addEventListener('visibilitychange',again); window.addEventListener('pageshow',e=>{ if(e.persisted) again(); });
  load();
});
