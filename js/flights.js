/* ============ Heybe — flights page ============ */
(function(){
const $=s=>document.querySelector(s);
let T, flex, tripType, selected=null;
let live={key:'',out:{},back:{},loading:false};          // route mode: Ryanair per-day prices
let any={key:'',deals:[],loading:false,error:null,origins:[]}; // anywhere mode

const RY_SITE={name:'Ryanair',color:'#073590',ab:'FR',url:o=>RYANAIR.bookUrl(o)};
const pax=()=>(T.adults||1)+(T.children||0);
const today=()=>{ const d=new Date(); d.setHours(0,0,0,0); return d; };

/* ---------- date window ---------- */
function range(){
  const s=H.parse(T.start), e=H.parse(T.end), t=today();
  let oF=H.add(s,-flex); if(oF<t) oF=t;
  let iF=H.add(e,-flex); if(iF<t) iF=t;
  return {outFrom:H.fmt(oF),outTo:H.fmt(H.add(s,flex)),inFrom:H.fmt(iF),inTo:H.fmt(H.add(e,flex))};
}
function monthsBetween(a,b){ const out=[]; let d=H.parse(a); d.setDate(1); const end=H.parse(b);
  while(d<=end){ out.push(H.fmt(d)); d=new Date(d.getFullYear(),d.getMonth()+1,1); } return out; }

/* ---------- estimate (used only where no real price exists) ---------- */
const DEP_W={0:7,1:1,2:-10,3:-9,4:-1,5:9,6:-4}, RET_W={0:10,1:4,2:-8,3:-8,4:0,5:3,6:-4};
function score(dep,ret,dOff,rOff,wantN){
  let s=50+DEP_W[dep.getDay()];
  if(ret){ s+=RET_W[ret.getDay()]+1.5*Math.abs(H.diff(dep,ret)-wantN); }
  return s+2*(Math.abs(dOff)+Math.abs(rOff||0));
}
const tier=s=>s<=40?'great':s<=50?'good':s<=60?'fair':'pricey';
const TIER_LABEL={great:'Likely cheapest',good:'Good bet',fair:'Average',pricey:'Likely pricey'};

const fareKey=(dep,ret)=>`${T.from}-${T.to}-${dep}-${ret||'ow'}-${T.cabin}`;
const fares=()=>H.load('fares',{});
const opts=(dep,ret,to)=>({from:T.from,to:to||T.to,dep,ret,adults:T.adults,children:T.children,cabin:T.cabin});

/* =====================================================================
   ANYWHERE MODE — live Ryanair round trips to every destination
   ===================================================================== */
let autoAgain=false, lastG={key:'',at:0,res:[]};   // Google deals of the last search: a tab coming back reuses them for an hour (no new SerpApi search)
async function loadAnywhere(){
  const r=range(), auto=autoAgain;
  const key=JSON.stringify([T.from,T.to,T.tripType,r,T.minNights,T.currency,T.nearby,T.direct,T.cabin]);
  if(any.key===key) return;
  any={key,deals:[],loading:true,error:null,origins:[]}; renderAnywhere();
  const signal=NET.begin('any');               // a newer search cancels this one
  try{
  const fromCountry=H.isCountry(T.from), fromAny=T.from==='ANY';
  // From = Anywhere: every city with a direct flight to the destination becomes an origin
  const toAirport=(T.to!=='ANY'&&!H.isCountry(T.to))?T.to:null;   // a single destination airport
  const origins=(fromAny ? await RYANAIR.sourcesTo(T.to,r.outFrom,r.inTo||r.outTo,T.currency,signal)
    : fromCountry ? AP.inCountry(T.from.slice(2),25).map(a=>a.code)
    : [T.from,...(T.nearby?AP.near(T.from,250,5).map(a=>a.code):[])]).filter(c=>c!==toAirport);   // Spain → Palma: Palma is not a departure
  if(any.key!==key) return;
  const toCC=H.isCountry(T.to)?T.to.slice(2):null;
  const rt=T.tripType==='rt';
  // every airline, live and free: Kiwi.com, side by side with Ryanair (not From = Anywhere: Kiwi lists one trip per destination)
  const kiwi=cur=>KIWI.anywhere({from:fromCountry?[T.from]:origins,to:toAirport||(toCC?T.to:null),outFrom:r.outFrom,outTo:r.outTo,
    ...(rt?{inFrom:r.inFrom,inTo:r.inTo,minN:T.minNights||1,maxN:60}:{}),currency:cur,direct:!!T.direct,cabin:T.cabin,signal}).catch(e=>e);
  const kiwiFirst=fromAny?null:kiwi(T.currency);
  // ask Ryanair a few airports at a time
  const res=[]; const queue=[...origins];
  await Promise.all([kiwiFirst,...Array.from({length:6},async()=>{ while(queue.length&&!signal.aborted){ const o=queue.shift();
    try{ res.push({ok:true,ry:o,v:await (rt
      ? RYANAIR.roundTrips({from:o,to:toAirport,...r,minN:T.minNights||1,maxN:60,currency:T.currency,signal})
      : RYANAIR.oneWays({from:o,to:toAirport,outFrom:r.outFrom,outTo:r.outTo,currency:T.currency,signal}))}); }
    catch(e){ res.push({ok:false}); } } })]);
  if(any.key!==key||signal.aborted) return;
  // Ryanair has no prices in some currencies (TRY): it answers in EUR, so the other sources are asked in the same currency and the prices compare
  const ry=res.find(x=>x.ok&&x.v.length), cur=(ry&&ry.v[0].cur)||T.currency;
  let kw=kiwiFirst&&await kiwiFirst;
  if(kiwiFirst&&cur!==T.currency&&Array.isArray(kw)) kw=await kiwi(cur);
  if(any.key!==key||signal.aborted) return;
  const kiwiOk=Array.isArray(kw)&&kw.length>0;
  if(kiwiOk) res.push({ok:true,kiwi:true,v:kw}); else if(kw) console.warn('Kiwi',kw);
  // Google Flights Explore (SerpApi, 250 searches a month) only when Kiwi did not answer: your exact dates, local server only, one search per airport
  const gNights=rt?H.diff(H.parse(T.start),H.parse(T.end)):0;   // Google prices your exact dates: too short for the shortest stay, skip it
  if(!kiwiOk&&!fromAny&&!fromCountry&&!(rt&&T.minNights&&gNights<T.minNights)&&await EXPLORE.available()){   // one way: Shortest stay is only for the budget
    const gKey=JSON.stringify([key,cur]);
    if(auto&&lastG.key===gKey&&Date.now()-lastG.at<3600e3) res.push(...lastG.res);   // back to an open tab: no new Google search within the hour
    else if(!auto){
      const g=[];
      await pool(EXPLORE.origins(T.from,T.nearby),2,async o=>{ g.push({ok:true,g:true,v:await EXPLORE.deals({from:o,dep:T.start,ret:rt?T.end:null,
        currency:cur,cabin:T.cabin,direct:!!T.direct,signal})}); },signal);
      res.push(...g); if(g.length) lastG={key:gKey,at:Date.now(),res:g};
      QUOTA.refresh();
    }
  }
  if(any.key!==key||signal.aborted) return;        // a newer search started
  // from one airport: cheapest per destination. From a country: cheapest per departure+destination pair
  const best=new Map(); let failed=0;
  const ryOk=new Set(res.filter(x=>x.ok&&x.ry).map(x=>x.ry));
  res.forEach(x=>{ if(!x.ok){ failed++; return; }
    x.v.forEach(d=>{ const a=AP.byCode(d.dest); d.cc=a?a.cc:'';
      if(x.kiwi&&ryOk.has(d.origin)&&(d.carriers||[]).every(c=>H.RY.includes(c))) return;   // Ryanair answered for this airport: its own live price, not a resold one
      if(toCC && d.cc!==toCC) return;
      if(!fromAny && !toAirport && origins.includes(d.dest)) return;   // skip domestic hops inside the origin set (unless that airport was asked for)
      H.keepBest(best,(fromCountry||fromAny)?d.origin+'>'+d.dest:d.dest,d); }); });
  const s=H.parse(T.start), e=H.parse(T.end);
  const prep=d=>{
    // the "place" shown for each deal: the destination normally, the departure city when From = Anywhere
    const pa=fromAny?AP.byCode(d.origin):null;
    d.key=d.origin+'>'+d.dest;
    d.pCode=fromAny?d.origin:d.dest; d.pCity=fromAny?(pa?pa.city||pa.name:d.origin):d.destCity; d.pCountry=fromAny?(pa?pa.country:''):d.country;
    if(fromAny) d.cc=pa?pa.cc:'';
    d.tag=fromAny?(H.isCountry(T.to)?'to '+d.dest:''):(d.origin!==T.from?'from '+d.origin:'');
    d.dep=d.outDep.slice(0,10); d.ret=d.inDep?d.inDep.slice(0,10):null;
    d.nights=d.ret?H.diff(H.parse(d.dep),H.parse(d.ret)):null;
    d.fit=Math.abs(H.diff(s,H.parse(d.dep)))+(d.ret?Math.abs(H.diff(e,H.parse(d.ret))):0);
    d.total=d.pp*pax(); return d; };
  any.deals=[...best.values()].map(d=>{ if(d.alt) prep(d.alt); return prep(d); });
  any.origins=origins; any.loading=false;
  if(!any.deals.length&&origins.length&&failed===origins.length) any.error='Could not load fares. Check your internet connection and try again.';
  renderAnywhere();
  }catch(e){ if(any.key!==key||/cancelled/.test(e&&e.message)) throw e;   // superseded: the newer search owns the screen
    console.warn(e); any.loading=false; any.error='Could not load fares. Press Search to try again.'; renderAnywhere(); }
}

/* ---------- trip budget: flight + stay as one total; live stay prices for the likeliest cities, an estimate for the rest ---------- */
const bud={stays:new Map(),key:'',asked:0,timer:0};   // stays: "city|ci|co" -> {night} (live) or {loading}
const budgetOn=()=>+T.budget>0;
function stayDates(d){ const ci=String(d.outArr||d.outDep).slice(0,10);
  return {ci,co:d.ret||H.fmt(H.add(H.parse(ci),BUDGET.nights(d,T)))}; }
const stayKey=d=>{ const s=stayDates(d); return [d.destCity,s.ci,s.co,d.cur||T.currency,Math.min(2,T.adults||1)].join('|'); };   // a EUR night is no TRY night
function priced(d){
  const live=bud.stays.get(stayKey(d)), est=BUDGET.estimate((AP.byCode(d.dest)||{}).cc,d.cur);
  d.stay=live&&live.night?{night:live.night,src:'live'}:est?{night:est,src:'est'}:null;
  const t=BUDGET.total(d,d.stay,T); d.stayTotal=t.stay; d.tripTotal=t.total; d.stayNights=t.nights; return d; }
const fits=d=>!budgetOn()||d.cur!==T.currency||priced(d).tripTotal<=T.budget;   // a TRY budget says nothing about a EUR price
const cost=d=>budgetOn()&&d.cur===T.currency?d.tripTotal:d.pp;   // what "cheapest" sorts by (the budget's trip total only in its own currency)
const stayLine=d=>`<div class="meta">✈️ ${H.money(d.total,d.cur)} + 🏨 ${d.stayTotal!=null
    ?`${H.money(d.stayTotal,d.cur)} <span class="fn">${d.stayNights} night${d.stayNights>1?'s':''} · ${d.stay.src==='live'?'live price':'estimate'}</span>`
    :'<span class="fn">stay price unknown</span>'}</div>
  <div class="meta"><b>≈ ${H.money(d.tripTotal,d.cur)}</b> trip total${d.cur===T.currency?` · budget ${H.money(T.budget,d.cur)}`:''}</div>`;
/* ask the free hotel source for the cheapest night in the 10 cities most likely to fit (one lookup per city and dates) */
async function fillStays(list){
  if(!budgetOn()) return;
  if(bud.key!==any.key){ bud.key=any.key; bud.asked=0; }
  const svc=await STAYS.available(); if(!svc||!svc.free) return;
  const todo=new Map();
  [...list].sort((a,b)=>a.tripTotal-b.tripTotal).filter(d=>d.tripTotal<=T.budget*1.25)
    .forEach(d=>{ const k=stayKey(d); if(!bud.stays.has(k)&&!todo.has(k)) todo.set(k,d); });
  const go=[...todo].slice(0,Math.max(0,10-bud.asked)); if(!go.length) return;
  bud.asked+=go.length; go.forEach(([k])=>bud.stays.set(k,{loading:true}));
  await pool(go,3,async([k,d])=>{ let night=null; const s=stayDates(d);
    try{ const r=await NET.json('/hotels/free?'+new URLSearchParams({q:d.destCity,ci:s.ci,co:s.co,adults:Math.min(2,T.adults||1),currency:d.cur||T.currency,limit:6,kind:'hotel'}),{},40000);   // a room, not a hostel bed
      if(r.ok&&r.data&&r.data.ok) night=BUDGET.cheapNight(r.data.properties); }catch(e){}
    bud.stays.set(k,{night});                        // no live price: the estimate stays
    clearTimeout(bud.timer); bud.timer=setTimeout(()=>{ if(H.isDealMode(T)&&!any.loading&&!any.error) renderAnywhere(); },200); });
}

function renderAnywhere(){
  const fromCountry=H.isCountry(T.from), fromAny=T.from==='ANY';
  any.deals.forEach(d=>{ d.total=d.pp*pax(); if(d.alt) d.alt.total=d.alt.pp*pax(); });   // travellers may have changed since the search
  $('#anyFrom').textContent=fromAny?`anywhere to ${H.cityOf(T.to)}`:H.cityOf(T.from)+(T.nearby&&!fromCountry?' & nearby':'')+(T.to!=='ANY'?' to '+H.cityOf(T.to):'');
  $('#dealsTitle').textContent=fromAny?'Every departure city':'Every destination';
  const r=range();
  const mainFrom=fromCountry?((AP.inCountry(T.from.slice(2),1)[0]||{}).code||'FRA'):T.from;
  $('#exploreSites').innerHTML=fromAny
    ? '<div class="empty" style="grid-column:1/-1">These "explore" sites only search outward from one city. Click 📅 on any departure city above to compare every airline for that route.</div>'
    : siteButtons(EXPLORE_SITES,{from:mainFrom,dep:T.start,ret:T.tripType==='rt'?T.end:null,adults:T.adults});
  if(any.loading){ $('#anyPicks').innerHTML=`<div class="loading" style="grid-column:1/-1">${fromAny?`Finding every city with flights to ${H.esc(H.cityOf(T.to))}…`:'Checking every destination…'}</div>`; $('#deals').innerHTML=''; $('#anySub').textContent=''; return; }
  if(any.error){ $('#anyPicks').innerHTML=`<div class="empty" style="grid-column:1/-1">${H.esc(any.error)}</div>`; $('#deals').innerHTML=''; return; }
  const visaOk=shown().filter(d=>VISA.pass(d.pCode));
  renderAlChips(any.deals.flatMap(d=>[d,d.alt]).filter(d=>d&&VISA.pass(d.pCode)));   // every airline stays in the menu, also the hidden ones
  const cand=visaOk.filter(alOk), all=cand.filter(fits), over=cand.length-all.length;
  const hidden=shown().length-visaOk.length;   // only what the visa filter hides: "Hide Ryanair" and the airline chips are separate
  const origNames=fromAny?H.count(any.origins.length,'city','cities'):fromCountry?`${H.count(any.origins.length,'airport')} in ${H.cityOf(T.from)}`:any.origins.join(', ');
  $('#anySub').textContent = all.length
    ? `${all.length} option${all.length>1?'s':''}${hidden?` (${hidden} hidden by the visa filter)`:''} found from ${origNames}${T.to!=='ANY'?' to '+H.cityOf(T.to):''}, leaving ${H.short(H.parse(r.outFrom))}–${H.short(H.parse(r.outTo))}${T.tripType==='rt'?`, returning ${H.short(H.parse(r.inFrom))}–${H.short(H.parse(r.inTo))}`:''}. Prices per person.`
      +(any.deals.some(d=>d.cur&&d.cur!==T.currency)?` Ryanair has no prices in ${T.currency}, so these are in ${any.deals.find(d=>d.cur!==T.currency).cur}; the budget and max price are not applied.`:'')
      +(budgetOn()?` Budget ${H.money(T.budget)} for flight + stay, ${pax()} traveller${pax()>1?'s':''}${over?` (${over} over budget hidden)`:''}. Stay: average of the 3 cheapest live prices where found, otherwise an estimate.`:'')
    : '';
  if(!all.length&&cand.length){
    $('#anyPicks').innerHTML=`<div class="empty" style="grid-column:1/-1">Nothing fits a budget of ${H.esc(H.money(T.budget))} for flight + stay. The cheapest trip here is about ${H.esc(H.money(Math.min(...cand.map(d=>d.tripTotal))))}. Raise the budget or try shorter or more flexible dates.</div>`;
    $('#deals').innerHTML=''; fillStays(cand); return; }
  if(!all.length){
    $('#anyPicks').innerHTML=`<div class="empty" style="grid-column:1/-1">No flights found from ${H.esc(origNames)}${T.to!=='ANY'?' to '+H.esc(H.cityOf(T.to)):''} in this window. ${T.nearby||fromCountry?'':'Tick <b>Also search nearby airports</b>, or '}use the all-airline sites below. 👇</div>`;
    $('#deals').innerHTML=''; return; }

  // top 3 picks: cheapest, then cheapest that's closest to your dates, then a "long stay" value pick
  const byPrice=[...all].sort((a,b)=>cost(a)-cost(b));
  const picks=[byPrice[0]];
  const fitPick=[...all].sort((a,b)=>a.fit-b.fit||cost(a)-cost(b)).find(d=>!picks.includes(d)); if(fitPick) picks.push(fitPick);
  for(const d of byPrice){ if(picks.length>=3) break; if(!picks.includes(d)) picks.push(d); }
  const labels=[budgetOn()?'Cheapest trip':'Cheapest','Closest to your dates','Great value'];
  $('#anyPicks').innerHTML=picks.map((d,i)=>`<div class="pick"><span class="rank">#${i+1}</span>
      <span class="badge ${i===1?'b-good':'b-great'}">${labels[i]}</span>
      <h3>${H.flag(d.cc)} ${H.esc(d.pCity)}${d.tag?` <span class="from-tag">${d.tag}</span>`:''}</h3>
      <div class="meta">${H.esc(d.pCountry)} · ${d.origin} → ${d.dest}</div>
      <div style="margin-top:6px">${VISA.badge(d.pCode)}</div>
      <div class="price">${H.money(d.pp,d.cur)}<span class="hint"> / person</span></div>
      <div class="meta">${H.nice(H.parse(d.dep))} ${H.time(d.outDep)}${d.ret?` → ${H.nice(H.parse(d.ret))} ${H.time(d.inDep)} · ${H.count(d.nights,'night')}`:''} ${WX.badge(d)}</div>
      <div class="meta">${alLogos(d)} <span class="fn">${H.esc([d.outFlight,d.inFlight].filter(Boolean).join(' / '))}</span> ${stopTag(d)}</div>
      ${altLine(d)}
      ${budgetOn()?stayLine(d):`<div class="meta">≈ ${H.money(d.total,d.cur)} for ${pax()} traveller${pax()>1?'s':''}</div>`}
      <div class="actions">
        <a class="btn primary sm" target="_blank" rel="noopener" href="${H.esc(dealBook(d))}">Book${!d.src||d.src==='ryanair'?' on Ryanair':d.src==='kiwi'?' on Kiwi.com':''} ↗</a>
        <button class="btn ghost sm" data-route="${d.dest}" data-origin="${d.origin}">📅 All dates</button>
        <button class="btn ghost sm" data-hotel="${d.key}">🏨 Stays</button>${dealShare(d)}</div></div>`).join('');
  renderDealList();
  bindDealButtons($('#anyPicks'));
  WX.fill($('#anyPicks'),picks);
  fillStays(cand);
}

const alOf=d=>H.alOf(d);
let noRyanair=false;                                // the "Hide Ryanair" switch, kept across searches
const fareOf=v=>H.pickFare(v,{noRyanair,sel:any.alSel});   // one-route view: the fare to show for a day
/* the Airlines menu or chips changed: redraw whichever view is on screen */
const alChanged=()=>{ if(T.tripType==='legs'){ renderLegs(); loadLegs().catch(quiet); } else if(T.tripType==='meet'){ renderMeet(); loadMeet().catch(quiet); } else if(isMulti(T.tripType)){ renderMulti(); loadMulti().catch(quiet); }   /* "Without Ryanair" searches again without Ryanair */ else if(H.isDealMode(T)) renderAnywhere(); else { renderRoute(); renderCal(); } };
const shown=()=>noRyanair?any.deals.map(d=>H.isRyanair(d)?d.alt:d).filter(Boolean):any.deals;
/* airline logo(s): both when the way back is a different airline (two one-way tickets) */
const alLogos=d=>H.alLogo(alOf(d),true)+(d.inAirline&&d.inAirline!==alOf(d)?' + '+H.alLogo(d.inAirline,true):'')+alMore(d);
/* Google names every airline of a trip ("Lufthansa and Air Dolomiti"): the ones after the first */
const alMore=d=>{ const n=String(d.alName||'').split(/,\s*(?:and\s+)?|\s+and\s+/).slice(1).filter(Boolean); return n.length?` <span class="fn">+ ${H.esc(n.join(', '))}</span>`:''; };
const AL_ALWAYS=['IB','UX'];                        // always in the Airlines menu (Iberia, Air Europa), even with no fare yet
const alOk=d=>!any.alSel||!any.alSel.size||any.alSel.has(alOf(d));
/* "Airlines" multi-select next to the visa filter: All / Without Ryanair, or tick the airlines you want.
   Shares its state with the airline chips (any.alSel, noRyanair). */
function renderAlMs(list){
  const host=$('#alMs'); if(!host) return;
  if(!host.classList.contains('ms')){
    host.classList.add('ms');
    host.innerHTML=`<button type="button" class="ms-btn"><span class="ms-val"></span><span class="ms-car">▾</span></button>
      <div class="ms-pop"><div class="ms-quick"><button type="button" data-p="all">All airlines</button><button type="button" data-p="nory">Without Ryanair</button></div><div class="ms-list"></div></div>`;
    H.menu(host);
    host.querySelectorAll('[data-p]').forEach(p=>p.onclick=()=>{ noRyanair=p.dataset.p==='nory'; any.alSel=new Set(); alChanged(); });
  }
  const cnt={}; list.forEach(d=>{ const c=alOf(d); if(c) cnt[c]=(cnt[c]||0)+1; });   // a Kiwi.com fare whose airline is not named yet has none
  const sel=any.alSel||new Set(), codes=[...new Set([...Object.keys(cnt),...[...sel].filter(c=>c!=='-'),...AL_ALWAYS])].sort((a,b)=>(cnt[b]||0)-(cnt[a]||0));
  host.querySelector('.ms-list').innerHTML=codes.map(c=>`<label class="ms-opt"><input type="checkbox" value="${H.esc(c)}"${H.alTicked(c,{noRyanair,sel})?' checked':''}><span>${H.alLogo(c,true)} <small>${cnt[c]||0} option${cnt[c]===1?'':'s'}</small></span></label>`).join('');
  host.querySelectorAll('.ms-list input').forEach(b=>b.onchange=()=>{
    const boxes=[...host.querySelectorAll('.ms-list input')], f=H.alFromTicks(boxes.map(x=>x.value),boxes.filter(x=>x.checked).map(x=>x.value));
    noRyanair=f.noRyanair; any.alSel=f.sel; alChanged(); });
  host.querySelector('.ms-val').textContent=sel.has('-')?'No airline':sel.size?[...sel].map(c=>AIRLINES[c]||c).join(', '):noRyanair?'Without Ryanair':'All airlines';
}

function renderAlChips(list){
  renderAlMs(list);
  const cnt={}; list.forEach(d=>{ const c=alOf(d); if(c) cnt[c]=(cnt[c]||0)+1; });
  const codes=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a]);
  if(!codes.length&&!noRyanair){ $('#alChips').innerHTML=''; return; }
  const sel=any.alSel||new Set();
  $('#alChips').innerHTML='<span class="al-lbl">Airlines:</span>'+`<button type="button" class="chip${noRyanair?' on':''}" data-nory title="Show the cheapest other airline for every place">🚫 Hide Ryanair</button>`+`<button type="button" class="chip${sel.size?'':' on'}" data-al="">All <small>${list.length}</small></button>`+
    codes.map(c=>`<button type="button" class="chip${sel.has(c)?' on':''}" data-al="${c}">${H.alLogo(c,true)} <small>${cnt[c]}</small></button>`).join('');
  $('#alChips').querySelector('[data-nory]').onclick=()=>{ noRyanair=!noRyanair; any.alSel=new Set(); renderAnywhere(); };
  $('#alChips').querySelectorAll('[data-al]').forEach(b=>b.onclick=()=>{ const c=b.dataset.al;
    if(!c) any.alSel=new Set(); else { any.alSel=any.alSel||new Set(); any.alSel.has(c)?any.alSel.delete(c):any.alSel.add(c); }
    renderAnywhere(); });
}
const dealBook=d=>d.src==='google'?FLIGHT_SITES[0].url({from:d.origin,to:d.dest,dep:d.dep,ret:d.ret,adults:T.adults,children:T.children,cabin:T.cabin})   // Google's own link is for 1 adult
  :d.src==='kiwi'?KIWI.book(d,T.adults,T.children)
  :RYANAIR.bookUrl({from:d.origin,to:d.dest,dep:d.dep,ret:d.ret,adults:T.adults,children:T.children});
/* a link that keeps working in a shared message, a calendar or a saved plan: Kiwi's exact links end after an hour, its search does not */
const dealKeep=d=>d.src==='kiwi'?KIWI.searchUrl({from:d.origin,to:d.dest,dep:String(d.dep||d.outDep).slice(0,10),ret:d.ret||null,adults:T.adults,children:T.children}):dealBook(d);
const dealCal=d=>CAL.make([{from:d.origin,to:d.dest,dep:d.outDep||d.dep,arr:d.outArr,airline:alOf(d),flight:d.outFlight,url:dealKeep(d)},
  d.ret&&{from:d.dest,to:d.origin,dep:d.inDep||d.ret,arr:d.inArr,airline:d.inAirline||alOf(d),flight:d.inFlight,url:dealKeep(d)}]);
const dealShare=d=>SHARE.btn(SHARE.flight({from:d.origin,to:d.dest,dep:d.dep,ret:d.ret,pp:d.pp,cur:d.cur,url:dealKeep(d)}),'',dealCal(d));
const stopTag=d=>{ const n=Math.max(d.stops||0,d.rstops||0);
  return (n?`<span class="stop-tag">${n} stop${n>1?'s':''}</span>`:'<span class="stop-tag direct">direct</span>')+
    srcTag(d); };

const srcTag=d=>d.src==='google'?`<span class="fn" title="Live price on Google Flights${d.at?', checked at '+new Date(d.at).toTimeString().slice(0,5):''}, for these exact dates"> · live · Google</span>`
  :d.src==='kiwi'?'<span class="fn" title="Live price on Kiwi.com for 1 adult: one booking, no self-transfer"> · live · Kiwi.com</span>'
  :'<span class="fn"> · live</span>';
/* the booking page for one day's fare a→b: Ryanair's own page, Kiwi's (for your travellers) or the source's link */
const fareBook=(v,from,to,day)=>!v?null:v.src==='ryanair'?RYANAIR.bookUrl({from,to,dep:day,ret:null,adults:T.adults,children:T.children})
  :v.src==='kiwi'?KIWI.book({...v,origin:from,dest:to,outDep:v.dep||day},T.adults,T.children):v.link||null;

/* the cheapest other airline when the best fare is Ryanair: "or Pegasus €80 · 1 stop · 12 Dec → 22 Dec" */
const altLine=d=>{ const a=d.alt; if(!a) return '';
  const n=Math.max(a.stops||0,a.rstops||0), dates=a.dep!==d.dep||a.ret!==d.ret?` · ${H.short(H.parse(a.dep))}${a.ret?' → '+H.short(H.parse(a.ret)):''}`:'';
  return `<div class="s alt-fare">or <a target="_blank" rel="noopener" href="${H.esc(dealBook(a))}">${H.alLogo(H.alOf(a),true)} <b>${H.money(a.pp,a.cur)}</b></a>`+
    ` · ${n?n+' stop'+(n>1?'s':''):'direct'}${dates}${srcTag(a)}</div>`; };

function renderDealList(){
  const q=AP.norm($('#qDest').value.trim()), max=parseFloat($('#qMax').value), sort=$('#qSort').value;
  let L=shown().filter(d=>VISA.pass(d.pCode)&&alOk(d)&&(!q||AP.norm(`${d.pCity} ${d.pCountry} ${d.pCode}`).includes(q))&&(isNaN(max)||d.cur!==T.currency||d.pp<=max)&&fits(d));
  L.sort(sort==='fit'?(a,b)=>a.fit-b.fit||cost(a)-cost(b):sort==='name'?(a,b)=>a.pCity.localeCompare(b.pCity):(a,b)=>cost(a)-cost(b));
  if(!L.length){ $('#deals').innerHTML='<div class="empty">Nothing matches these filters.</div>'; return; }
  $('#deals').innerHTML=L.map(d=>`<div class="deal">
      <span class="fl">${H.flag(d.cc)||'✈️'}</span>
      <div><div class="t">${H.esc(d.pCity)}<small>${H.esc(d.pCountry)} · ${d.pCode}</small>${d.tag?`<span class="from-tag">${d.tag}</span>`:''} ${VISA.badge(d.pCode)}</div>
        <div class="s">${alLogos(d)} ${stopTag(d)} 🛫 ${H.nice(H.parse(d.dep))} ${H.time(d.outDep)} <span class="fn">${H.esc(d.outFlight||'')}</span>${d.ret?` &nbsp;🛬 ${H.nice(H.parse(d.ret))} ${H.time(d.inDep)} <span class="fn">${H.esc(d.inFlight||'')}</span> · ${H.count(d.nights,'night')}`:' · one way'} ${WX.badge(d)}</div>${altLine(d)}</div>
      <div class="amt">${H.money(d.pp,d.cur)}<small>per person · ${budgetOn()?`≈ ${H.money(d.tripTotal,d.cur)} with ${d.stayTotal!=null?`stay${d.stay.src==='est'?' (est.)':''}`:'flights only'}`:`≈ ${H.money(d.total,d.cur)} total`}</small></div>
      <div class="acts">
        <a class="btn primary sm" target="_blank" rel="noopener" href="${H.esc(dealBook(d))}">Book ↗</a>
        <a class="btn ghost sm" target="_blank" rel="noopener" title="Compare all airlines on Google Flights" href="${H.esc(FLIGHT_SITES[0].url({from:d.origin,to:d.dest,dep:d.dep,ret:d.ret,adults:T.adults,children:T.children,cabin:T.cabin}))}">Compare ↗</a>
        <button class="btn ghost sm" data-route="${d.dest}" data-origin="${d.origin}" title="See every date combination">📅</button>
        <button class="btn ghost sm" data-hotel="${d.key}" title="Plan where to stay on these dates">🏨</button>${dealShare(d)}</div></div>`).join('');
  bindDealButtons($('#deals'));
  WX.fill($('#deals'),L);
}

function bindDealButtons(root){
  root.querySelectorAll('[data-route]').forEach(b=>b.onclick=()=>{
    const code=b.dataset.route, org=b.dataset.origin; setAirport($('#f').to,code); setAirport($('#f').from,org);
    H.setTrip({from:org,to:code,city:H.hotelCity(code),chosen:null}); selected=null; render(); window.scrollTo({top:0,behavior:'smooth'});
  });
  root.querySelectorAll('[data-hotel]').forEach(b=>b.onclick=()=>{
    const d=shown().find(x=>x.key===b.dataset.hotel); if(!d) return;
    const {ci,co}=stayDates(d);   // the nights the trip budget counts
    STAYS.start({cities:[STAYS.city(d.dest,ci,co,d.destCity)],flightPP:d.pp,cur:d.cur,label:`${d.origin} → ${d.destCity}`,
      flights:[{from:d.origin,to:d.dest,dep:d.dep,ret:d.ret||null,url:dealKeep(d),time:d.outDep,arr:d.outArr,rtime:d.inDep,rarr:d.inArr}]});
  });
}

/* ---------- 🏨 on every flight option: the stay planner on the Hotels page, for that option's nights ---------- */
const stayLen=()=>BUDGET.nights({},T);   // one way: as many nights as the trip's dates (or the minimum nights), like the trip budget
/* the day a fare lands (a night flight lands the next day); the day itself when the fare is for another day or has no times */
const fareDay=(v,day)=>!!v&&String(v.dep||'').slice(0,10)===day;
const landDay=(v,day)=>String(fareDay(v,day)&&v.arr?v.arr:day).slice(0,10);
const stayEnd=(ci,ret)=>ret||H.fmt(H.add(H.parse(ci),stayLen()));
/* one destination, there (and back): the route's date picks and the fare calendar */
function stayRoute({ds,rs,out,back,pp,cur,url}){
  const ci=landDay(out,ds), at=(v,d)=>fareDay(v,d)?v:{};
  STAYS.start({cities:[STAYS.city(T.to,ci,stayEnd(ci,rs))],flightPP:pp,cur:cur||T.currency,label:`${T.from} → ${H.cityOf(T.to)}`,
    flights:[{from:T.from,to:T.to,dep:ds,ret:rs||null,url,time:at(out,ds).dep,arr:at(out,ds).arr,rtime:rs?at(back,rs).dep:null,rarr:rs?at(back,rs).arr:null}]});
}

/* =====================================================================
   ROUTE MODE — date grid for one destination
   ===================================================================== */
async function loadLive(){
  const r=range(), key=JSON.stringify([T.from,T.to,T.tripType,r,T.currency,T.direct,T.cabin]);
  if(live.key===key) return;
  live={key,out:{},back:{},loading:true};
  const signal=NET.begin('live');
  try{
  const [out,back]=await Promise.all([
    FARES.perDay(T.from,T.to,monthsBetween(r.outFrom,r.outTo),T.currency,!!T.direct,signal,{kiwi:[r.outFrom,r.outTo],cabin:T.cabin}),
    T.tripType==='rt'?FARES.perDay(T.to,T.from,monthsBetween(r.inFrom,r.inTo),T.currency,!!T.direct,signal,{kiwi:[r.inFrom,r.inTo],cabin:T.cabin}):Promise.resolve({})]);
  if(live.key!==key) return;
  live.out=out; live.back=back; live.loading=false; renderRoute();
  }catch(e){ if(live.key!==key||/cancelled/.test(e&&e.message)) throw e;
    console.warn(e); live.loading=false; renderRoute(); H.toast('Could not load prices. Press Search to try again'); }
}

function combos(){
  const s=H.parse(T.start), e=H.parse(T.end), wantN=T.tripType==='rt'?H.diff(s,e):0, out=[], t=today(), F=fares();
  for(let d=-flex; d<=flex; d++){
    const dep=H.add(s,d); if(dep<t) continue;
    const rets=T.tripType==='ow'?[null]:Array.from({length:2*flex+1},(_,i)=>H.add(e,i-flex));
    rets.forEach((ret,i)=>{
      const r=ret?i-flex:0, n=ret?H.diff(dep,ret):null;
      if(ret && n<Math.max(1,T.minNights||1)) return;
      const c={dep,ret,dOff:d,rOff:r,nights:n,score:score(dep,ret,d,r,wantN),ds:H.fmt(dep),rs:ret?H.fmt(ret):null};
      const o=fareOf(live.out[c.ds]), b=c.rs?fareOf(live.back[c.rs]):null;
      if(o && (!c.rs || b)){ c.livePP=o.price+(b?b.price:0); c.liveCur=o.cur; c.liveTotal=c.livePP*pax();
        c.al=[...new Set([H.alOf(o),b&&H.alOf(b)].filter(Boolean))]; c.ryan=o.src==='ryanair'&&(!b||b.src==='ryanair');
        c.legs=[o,b].filter(Boolean); c.srcName=c.al.map(x=>AIRLINES[x]||x).join(' + ')+(c.ryan?' (live)':''); }
      c.fare=F[fareKey(c.ds,c.rs)]||null;
      // best known real price for ranking
      const cands=[]; if(c.liveTotal!=null) cands.push({p:c.liveTotal,src:c.srcName,cur:c.liveCur,live:true}); if(c.fare) cands.push({p:c.fare.price,src:c.fare.site,cur:c.fare.cur});
      c.best=cands.sort((a,b)=>a.p-b.p)[0]||null;
      out.push(c);
    });
  }
  return out;
}
const shiftText=c=>{ const f=n=>n===0?'on plan':(n>0?'+':'')+n+'d'; return c.ret?`leave ${f(c.dOff)}, return ${f(c.rOff)}`:(c.dOff?`${f(c.dOff)} from plan`:'on plan'); };

/* the share message for one date pair: Ryanair's page when it is a Ryanair fare, else Google Flights for the whole trip */
const dateUrl=c=>{ const o=opts(c.ds,c.rs); return c.ryan?RYANAIR.bookUrl(o):FLIGHT_SITES[0].url(o); };
const dateText=c=>SHARE.flight({from:T.from,to:T.to,dep:c.ds,ret:c.rs,pp:c.livePP,cur:c.liveCur,url:dateUrl(c)});
/* for the calendar: the flights' own times when there is a fare that day, else the days only */
const dayFlight=(v,from,to,day,url)=>{ const ok=v&&String(v.dep||'').slice(0,10)===day;
  return {from,to,dep:ok?v.dep:day,arr:ok?v.arr:null,airline:ok?H.alOf(v):null,flight:ok?v.flight||v.outFlight:null,url}; };
const dateCal=c=>{ const L=c.legs||[], u=dateUrl(c); return CAL.make([dayFlight(L[0],T.from,T.to,c.ds,u),c.rs&&dayFlight(L[1],T.to,T.from,c.rs,u)]); };
const stayPick=c=>{ const L=c.legs||[]; stayRoute({ds:c.ds,rs:c.rs,out:L[0],back:L[1],pp:c.livePP,cur:c.liveCur,url:dateUrl(c)}); };
function renderRoute(){
  renderAlMs([...Object.values(live.out),...Object.values(live.back)].flatMap(v=>[v,v.alt]).filter(Boolean));
  const C=combos(), hasLive=C.some(c=>c.liveTotal!=null);
  $('#liveTag').classList.toggle('hidden',!hasLive);
  // picks
  const priced=C.filter(c=>c.best).sort((a,b)=>a.best.p-b.best.p), est=C.filter(c=>!c.best).sort((a,b)=>a.score-b.score);
  const picks=priced.slice(0,3);
  for(const c of est){ if(picks.length>=3) break; if(picks.filter(p=>!p.best).some(p=>p.ds===c.ds||(c.rs&&p.rs===c.rs))) continue; picks.push(c); }   // one way has no return day to compare
  $('#picksSub').textContent = live.loading ? 'Checking live prices…'
    : priced.length ? `${C.length} date combinations checked. ${hasLive?'These are real fares from the airlines':'Ranked by the fares you saved'}${picks.length>priced.length?', topped up with estimates':''}.`
    : `${C.length} date combinations checked. No fares found for these dates, so these are estimates. Open the sites and save what you find.`;
  if(!C.length){ $('#picks').innerHTML='<div class="empty" style="grid-column:1/-1">No valid date combinations. Dates must be in the future.</div>'; }
  else $('#picks').innerHTML=picks.map((c,i)=>{
    const t=tier(c.score);
    const badge=c.best?`<span class="badge" style="background:var(--ocean)">${i===0?'Cheapest found':'Real price'}</span>`:`<span class="badge b-${t}">${TIER_LABEL[t]}</span>`;
    return `<div class="pick"><span class="rank">#${i+1}</span>${badge}
      <h3>${H.nice(c.dep)}${c.ret?' → '+H.nice(c.ret):''}</h3>
      <div class="meta">${c.ret?H.count(c.nights,'night')+' · ':''}${shiftText(c)}</div>
      ${c.best?`<div class="price">${H.money(c.best.p,c.best.cur)}</div><div class="meta">${c.best.live?c.al.map(x=>H.alLogo(x)).join('')+' ':''}${pax()} traveller${pax()>1?'s':''} · ${H.esc(c.best.src)}${c.best.live?` · ${H.money(c.livePP,c.liveCur)} pp`:''}</div>`:''}
      <div class="actions">
        ${c.ryan?`<a class="btn primary sm" target="_blank" rel="noopener" href="${H.esc(RYANAIR.bookUrl(opts(c.ds,c.rs)))}">Ryanair ↗</a>`:(c.legs||[]).map((l,i)=>{ const u=fareBook(l,i?T.to:T.from,i?T.from:T.to,i?c.rs:c.ds); return u?`<a class="btn primary sm" target="_blank" rel="noopener" href="${H.esc(u)}">${i?'Return':'Outbound'} ↗</a>`:''; }).join('')}
        <a class="btn ${c.liveTotal!=null&&(c.ryan||(c.legs||[]).some(l=>l.link))?'ghost':'primary'} sm" target="_blank" rel="noopener" href="${H.esc(FLIGHT_SITES[0].url(opts(c.ds,c.rs)))}">Google Flights ↗</a>
        <button class="btn ghost sm" data-pick="${c.ds}|${c.rs||''}">All sites</button><button class="btn ghost sm" data-stay="${c.ds}|${c.rs||''}" title="Plan where to stay on these dates">🏨 Stays</button>${SHARE.btn(dateText(c),'',dateCal(c))}</div></div>`;
  }).join('');
  const pickOf=k=>{ const [d,r]=k.split('|'); return C.find(c=>c.ds===d&&(c.rs||'')===r); };
  $('#picks').querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>select(pickOf(b.dataset.pick)));
  $('#picks').querySelectorAll('[data-stay]').forEach(b=>b.onclick=()=>{ const c=pickOf(b.dataset.stay); if(c) stayPick(c); });
  renderMatrix(C); renderFares();
  if(selected){ const c=C.find(c=>c.ds===selected.ds&&c.rs===selected.rs); c?showDetail(c,hasLive):$('#detail').classList.remove('show'); }
}

function renderMatrix(C){
  const m=$('#matrix');
  if(!C.length){ m.innerHTML='<tr><td class="na">No combinations</td></tr>'; return; }
  const min=Math.min(...C.filter(c=>c.best).map(c=>c.best.p));
  const cls=c=>c.best?(c.best.p===min?'c-best':'c-price'):'c-'+tier(c.score);
  const isSel=c=>selected&&selected.ds===c.ds&&selected.rs===c.rs?' sel':'';
  const txt=c=>c.best?`${H.money(c.best.p,c.best.cur)}<small>${c.nights?c.nights+'n · ':''}${c.best.live?H.esc(c.al.join('+')):H.esc(c.best.src)}</small>`
                     :`${c.nights?H.count(c.nights,'night'):H.dow(c.dep)}<small>${live.loading?'checking…':TIER_LABEL[tier(c.score)].replace('Likely ','')}</small>`;
  if(T.tripType==='ow'){
    m.innerHTML=`<tr>${C.map(c=>`<th class="${c.dOff===0?'want':''}">${H.nice(c.dep)}</th>`).join('')}</tr>
      <tr>${C.map(c=>`<td class="${cls(c)}${c.dOff===0?' target':''}${isSel(c)}" data-k="${c.ds}|">${txt(c)}</td>`).join('')}</tr>`;
  }else{
    const deps=[...new Set(C.map(c=>c.ds))].sort(), rets=[...new Set(C.map(c=>c.rs))].sort(), map={};
    C.forEach(c=>map[c.ds+'|'+c.rs]=c);
    m.innerHTML=`<tr><th class="corner">Leave ↓ / Return →</th>${rets.map(r=>`<th class="${r===T.end?'want':''}">${H.nice(H.parse(r))}</th>`).join('')}</tr>`+
      deps.map(d=>`<tr><th class="${d===T.start?'want':''}" style="text-align:right">${H.nice(H.parse(d))}</th>${rets.map(r=>{
        const c=map[d+'|'+r]; if(!c) return '<td class="na">·</td>';
        return `<td class="${cls(c)}${(c.dOff===0&&c.rOff===0)?' target':''}${isSel(c)}" data-k="${d}|${r}">${txt(c)}</td>`;
      }).join('')}</tr>`).join('');
  }
  m.querySelectorAll('td[data-k]').forEach(td=>td.onclick=()=>{ const [d,r]=td.dataset.k.split('|'); select(C.find(c=>c.ds===d&&(c.rs||'')===r)); });
}

/* live price for one date pair, every airline, from Google Flights on the local server. Opening the dates asks it for free (no key);
   only when that does not answer, the button asks the paid backups (SerpApi 250 searches a month, then Scrape.do, HasData). */
const liveRes={}, livePending=new Set(), liveMiss={};   // liveMiss: key → {at,paid,msg} when the free check did not answer
const liveKey=c=>[T.from,T.to,c.ds,c.rs||'',T.adults||1,T.children||0,T.currency,T.cabin,T.direct?1:0].join('|');   // everything the price depends on
const liveServed=()=>/^https?:$/.test(location.protocol);
async function liveQuota(){ try{ const r=await NET.json('/serpapi/usage',{},8000);
  if(r.ok&&r.data&&r.data.ok&&r.data.left!=null) $('#liveQuota').textContent=`Google Flights did not answer the free check. This uses 1 paid search: ${r.data.left} of ${r.data.limit} SerpApi searches left this month.`; }catch(e){} }
function liveHtml(d){
  const via={serpapi:'SerpApi',scrapedo:'Scrape.do',hasdata:'HasData'}[d.source];
  if(!d.flights.length) return '<div class="empty">Google Flights has no flights on these dates.</div>';
  const hm=s=>s?s.slice(11,16):'', lvl={low:'🟢 Cheaper than usual',typical:'🟡 Typical price',high:'🔴 Pricier than usual'}[d.level];
  return `<p class="sub">${lvl?lvl+' · ':''}${d.roundTrip?'Round-trip price (outbound flight shown)':'One-way price'} · total for ${pax()} traveller${pax()>1?'s':''} · Google Flights${via?' via '+via:''}, checked ${new Date(d.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</p>
    <div class="live-list">${d.flights.slice(0,8).map(f=>{ const a=f.legs[0]||{}, z=f.legs[f.legs.length-1]||{};
      return `<div class="live-row"><b>${H.money(f.price,T.currency)}</b><span>${H.esc(f.airlines.join(' + '))}</span><span>${hm(a.dep)}–${hm(z.arr)} · ${f.stops?f.stops+' stop'+(f.stops>1?'s':''):'direct'}</span></div>`; }).join('')}</div>
    ${d.link?`<a class="btn ghost sm" target="_blank" rel="noopener" href="${H.esc(d.link)}">Book on Google Flights ↗</a>`:''}`;
}
const liveErr=e=>`<div class="empty">${location.protocol==='about:'?'Live prices from Google Flights work only on the computer running start.bat.'
  :e.status===404?'Close the start.bat window and open it again to turn on live prices.'
  :e.message==='Request timed out'?'Google Flights took too long. Try again.'
  :e.status?'Live price unavailable: '+H.esc(e.message):'Live prices from Google Flights need the local server: double-click start.bat.'}</div>`;
/* the box for date pair c: the answer, "asking…", or the button (paid backups, or try the free check again) */
function liveShow(c,err){
  const k=liveKey(c), miss=liveMiss[k], res=liveRes[k], busy=livePending.has(k), served=liveServed();
  $('#liveRes').innerHTML=busy?'<p class="sub">Asking Google Flights…</p>':res?liveHtml(res):err||(miss&&!miss.paid?`<p class="sub">${H.esc(miss.msg)}</p>`:'');   // paid: the line by the button says it
  const btn=$('#liveBtn'), free=served&&miss&&!miss.paid;
  btn.classList.toggle('hidden',busy||!!res||(served&&!miss));   // on the local server the free check runs by itself
  btn.textContent=free?'↻ Try the free check again':'🔴 Live price · all airlines';
  btn.onclick=()=>liveAsk(c,free);   // the paid button still asks the free source first, on the server
  $('#liveQuota').textContent=busy||res?'':free?'Google Flights did not answer. Nothing is paid for: try again in a few minutes.'
    :served?'Google Flights did not answer the free check. This uses 1 paid search.':'Google Flights, right now. Needs the computer running start.bat.';
  if(served&&miss&&miss.paid&&!busy&&!res) liveQuota();
}
async function liveAsk(c,free){
  const k=liveKey(c); if(livePending.has(k)) return;
  livePending.add(k); liveShow(c);
  let err=null;
  try{ const p={from:T.from,to:T.to,dep:c.ds,ret:c.rs||'',adults:T.adults||1,children:T.children||0,currency:T.currency,cabin:T.cabin};
    if(T.direct) p.direct='1'; if(free) p.free='1';
    const r=await NET.json('/flights/live?'+new URLSearchParams(p),{},35000);
    if(!r.ok||!r.data||!r.data.ok) throw Object.assign(new Error((r.data&&r.data.error)||'HTTP '+r.status),{status:r.status,paid:!!(r.data&&r.data.paid)});
    liveRes[k]=r.data; delete liveMiss[k];
    if(r.data.source&&r.data.source!=='google') QUOTA.refresh();
  }catch(e){
    if(free&&liveServed()) liveMiss[k]={at:Date.now(),paid:e.status===503&&e.paid,   // offer what is left
      msg:e.message==='Request timed out'?'Google Flights took too long.':e.status?e.message:'Could not reach the server for the Google Flights check.'};
    else err=liveErr(e);
  }
  livePending.delete(k);
  if(selected&&liveKey(selected)===k) liveShow(c,err);     // still looking at the same dates
}
function liveSetup(c){
  const k=liveKey(c), ok=/^[A-Z]{3}$/.test(T.from)&&/^[A-Z]{3}$/.test(T.to);
  $('#liveBox').classList.toggle('hidden',!ok); if(!ok) return;
  const miss=liveMiss[k];   // a free check that did not answer is not asked again by itself for 10 minutes
  if(liveServed()&&!liveRes[k]&&!livePending.has(k)&&!(miss&&Date.now()-miss.at<600e3)) liveAsk(c,true);
  else liveShow(c);
}

function select(c){ selected={ds:c.ds,rs:c.rs}; renderRoute(); $('#detail').scrollIntoView({behavior:'smooth',block:'start'}); }
function showDetail(c,hasLive){
  const o=opts(c.ds,c.rs), sites=hasLive?[RY_SITE,...FLIGHT_SITES]:FLIGHT_SITES;
  const wx={dest:T.to,dep:c.ds,ret:c.rs};
  $('#dTitle').innerHTML=`✈️ ${H.nice(c.dep)}${c.ret?' → '+H.nice(c.ret):''} ${WX.badge(wx)}`; WX.fill($('#dTitle'),[wx]);
  $('#dSub').textContent=`${T.from} → ${T.to}${c.ret?' · '+H.count(c.nights,'night'):''} · ${shiftText(c)}`+
    (c.liveTotal!=null?` · live fare: ${H.money(c.livePP,c.liveCur)} pp, ≈ ${H.money(c.liveTotal,c.liveCur)} total`:` · estimate: ${TIER_LABEL[tier(c.score)].toLowerCase()}`);
  $('#dSites').innerHTML=siteButtons(sites,o); liveSetup(c);
  $('#fSite').innerHTML=sites.map(s=>`<option>${s.name}</option>`).join('')+'<option>Airline website</option><option>Other</option>';
  $('#fPrice').value=c.fare?c.fare.price:''; $('#fNote').value=c.fare?c.fare.note||'':''; if(c.fare) $('#fSite').value=c.fare.site;
  const ds=$('#dShare'), dc=dateCal(c); ds.dataset.share=dateText(c);
  if(dc){ ds.dataset.cal=JSON.stringify(dc); ds.title='Share, or add to your calendar'; } else { delete ds.dataset.cal; ds.title='Share on WhatsApp or copy'; }
  $('#openAll').onclick=()=>openAll(sites,o);
  $('#useHotel').onclick=()=>stayPick(c);
  $('#fSave').onclick=()=>{
    const p=parseFloat($('#fPrice').value), F=fares(), k=fareKey(c.ds,c.rs);
    if(isNaN(p)){ if(F[k]){ delete F[k]; H.save('fares',F); H.toast('Fare removed'); renderRoute(); } else H.toast('Enter a price first'); return; }
    F[k]={price:p,site:$('#fSite').value,note:$('#fNote').value.trim(),from:T.from,to:T.to,dep:c.ds,ret:c.rs,cabin:T.cabin,cur:T.currency,at:Date.now()};
    H.save('fares',F); H.toast('Fare saved 🎉'); renderRoute();
  };
  $('#detail').classList.add('show');
}

function renderFares(){
  const all=Object.entries(fares()).filter(([k,f])=>f.from===T.from&&f.to===T.to).sort((a,b)=>a[1].price-b[1].price);
  if(!all.length){ $('#fares').innerHTML='<div class="empty">No fares saved yet. Click a date, open a site, and write down what you see. 🐚</div>'; return; }
  $('#fares').innerHTML=all.map(([k,f],i)=>{
    const d=H.parse(f.dep), r=f.ret?H.parse(f.ret):null;
    return `<div class="item${i===0?' best':''}"><div><div class="t">${i===0?'🏆 ':''}${H.nice(d)}${r?' → '+H.nice(r)+` · ${H.count(H.diff(d,r),'night')}`:' (one way)'}</div>
      <div class="s">${H.esc(f.site)}${f.note?' · '+H.esc(f.note):''} · ${f.cabin.replace('_',' ')}</div></div>
      <div class="row"><span class="amt">${H.money(f.price,f.cur)}</span>
      <button class="x" data-del="${H.esc(k)}" title="Remove">✕</button></div></div>`;
  }).join('');
  $('#fares').querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{ const F=fares(); delete F[b.dataset.del]; H.save('fares',F); renderRoute(); });
}

/* =====================================================================
   MULTI-CITY — HOME → A → B → HOME
   ===================================================================== */
let mc={key:'',res:null,loading:false,msg:'',err:null};
/* 'via' = A → ? → last stop → home; 'open' = the same, but the last flight goes on to another airport B */
function isVia(t){ return t==='via'||t==='open'; }
/* every tab whose results show in the multi-city panel; 'route' = Build a route: the user's own stops in order */
function isMulti(t){ return t==='mc'||t==='route'||isVia(t); }
const fixedStop=s=>!!s&&s!=='ANY'&&!H.isCountry(s);
/* the airport typed in "Finish at (B)", or null after telling the user what is wrong */
function endCode(){ const el=$('#viaEnd'), c=el.value.trim()?H.codeOf(el):'';
  if(!c||H.isCountry(c)){ H.toast('Pick the airport where the trip ends (B), e.g. Istanbul, or 🌍 Anywhere'); el.focus(); return null; }
  return c; }
function mcParams(){
  const s=H.parse(T.start), e=H.parse(T.end);
  const via=isVia(T.tripType);
  if(T.tripType==='route') return {mode:'route',from:T.from,stops:(T.routeStops&&T.routeStops.length?T.routeStops:['ANY']).slice(0,5),end:T.routeEnd||null,anyOrder:!!T.routeAnyOrder,nights:(T.routeNights||[]).slice(0,5),
    outFrom:H.fmt(H.add(s,-flex)),outTo:H.fmt(H.add(s,flex)),latest:H.fmt(H.add(e,flex)),minN:T.mcMin||3,maxN:Math.max(T.mcMin||3,T.mcMax||5),currency:T.currency,noRy:noRyanair};
  return {mode:via?'via':'mc',from:T.from,last:via?(T.viaLast||null):null,end:T.tripType==='open'?(T.viaEnd||null):null,stops:via?(T.mcStops||1):(T.mcCities||2),outFrom:H.fmt(H.add(s,-flex)),outTo:H.fmt(H.add(s,flex)),latest:H.fmt(H.add(e,flex)),
    minN:T.mcMin||3,maxN:Math.max(T.mcMin||3,T.mcMax||5),currency:T.currency,noRy:noRyanair,must:via?(T.viaMid||null):(T.mcMust&&T.mcMust!=='ANY'?T.mcMust:null)};
}
async function loadMulti(){
  const p=mcParams(), key=JSON.stringify(p); if(mc.key===key) return;
  if(p.mode==='via'&&!p.last){ mc={key,res:null,loading:false,msg:'',err:'Pick your last stop before home (e.g. Mallorca) in the form above, then press Search.'}; renderMulti(); return; }
  if(T.tripType==='open'&&!p.end){ mc={key,res:null,loading:false,msg:'',err:'Pick where the trip ends (B, e.g. Istanbul) in the form above, then press Search.'}; renderMulti(); return; }
  mc={key,res:null,loading:true,msg:'Starting…',err:null}; renderMulti();
  const signal=mc.signal=NET.begin('mc');
  try{ const r=await (p.mode==='route'?MULTI.route:p.mode==='via'?MULTI.viaLoop:MULTI.search)({...p,signal},m=>{ if(mc.key===key){ mc.msg=m; renderMulti(); } }); if(mc.key!==key||signal.aborted) return; mc.res=r; mc.note=r.note||null; }
  catch(e){ if(mc.key!==key||signal.aborted) return; mc.err='Could not load flights. Check your internet connection and try again.'; }
  mc.loading=false; renderMulti();
}
/* the booking page of one flight: Ryanair's own, or Kiwi.com's for your travellers. keep: Kiwi's search instead of its exact link,
   which ends after an hour (a shared message, a calendar, a saved plan) */
const kiwiBook=(v,from,to,day,keep,adults=T.adults,children=T.children)=>keep?KIWI.searchUrl({from,to,dep:day,adults,children})
  :KIWI.book({...v,origin:from,dest:to,outDep:v.dep||day,inDep:null},adults,children);
const legBook=(l,keep)=>l.src==='kiwi'?kiwiBook(l,l.from,l.to,String(l.dep).slice(0,10),keep)
  :RYANAIR.bookUrl({from:l.from,to:l.to,dep:String(l.dep).slice(0,10),ret:null,adults:T.adults,children:T.children});
/* a flight's airline logo; a Kiwi.com fare whose airline is not named yet shows "Kiwi.com", never Ryanair's logo */
const legAl=l=>H.alLogo(l.airline||(l.src==='kiwi'?l.alName||'Kiwi.com':H.carrier(l.flight||l.outFlight)));
const bookTitle=l=>l.src==='kiwi'?'Book this flight on Kiwi.com':'Book this flight on Ryanair';
const legLine=(l,i)=>`<div class="mc-leg"><span class="n">${i+1}</span><span>${legAl(l)} ${H.nice(H.parse(l.dep.slice(0,10)))} ${H.time(l.dep)}</span>
  <b>${l.from} → ${l.to}</b><span class="p">${priceFmt(l.price,l.cur)}</span>
  <a target="_blank" rel="noopener" title="${bookTitle(l)}" href="${H.esc(legBook(l))}">Book ↗</a></div>`;
/* multi-city trips under the Airlines menu (Without Ryanair / ticked airlines) */
const mcTrips=()=>mc.res?mc.res.itineraries.map(it=>H.filterTrip(it,{noRyanair,sel:any.alSel})).filter(Boolean):[];
/* the stays of a multi-city trip as {dest, dep, ret} for the weather badges (arrival day -> next flight's day) */
const mcStops=it=>it.legs.slice(0,-1).map((l,i)=>({dest:l.to,dep:String(l.arr||l.dep).slice(0,10),ret:String(it.legs[i+1].dep).slice(0,10)}));
const chain=it=>`<div class="chain"><span>${it.legs[0].from}</span><i>✈</i>${it.stops.map((s,i)=>`<span>${H.flag((AP.byCode(it.legs[i].to)||{}).cc)} ${H.esc(s)} <small>${it.nights[i]}n</small> ${WX.badge(mcStops(it)[i]||{})} <span title="${H.esc(VISA.info(it.legs[i].to).label)}">${VISA.info(it.legs[i].to).icon}</span></span><i>✈</i>`).join('')}<span>${it.legs[it.legs.length-1].to}</span></div>`;
const mcShare=it=>SHARE.trip({legs:it.legs.map(l=>({from:l.from,to:l.to,dep:l.dep,url:legBook(l,true)})),nights:nightsOf(it),pp:it.total,cur:it.cur});
/* for the calendar: every flight, and a stay in each city between two flights */
const mcCal=it=>CAL.make(it.legs.map(l=>({from:l.from,to:l.to,dep:l.dep,arr:l.arr,airline:l.airline,flight:l.flight,url:legBook(l,true)})),STAYS.fromLegs(it.legs));
const nightsOf=it=>it.nights.reduce((a,b)=>a+b,0);
const mcVisaOk=it=>it.legs.slice(0,-1).every(l=>VISA.pass(l.to));

function mcSorted(){
  if(!mc.res) return [];
  const q=AP.norm($('#mcQ').value.trim()), max=parseFloat($('#mcMaxP').value), sort=$('#mcSort').value;
  let L=mcTrips().filter(it=>mcVisaOk(it)&&(!q||AP.norm(it.legs.slice(0,-1).map(l=>l.city+' '+l.country+' '+l.to).join(' ')).includes(q))&&(isNaN(max)||it.total<=max));
  const nights=nightsOf;
  L.sort(sort==='long'?(a,b)=>nights(b)-nights(a)||a.total-b.total:sort==='balanced'?(a,b)=>a.total/nights(a)-b.total/nights(b):(a,b)=>a.total-b.total);
  return L;
}
function renderMulti(){
  const p=mcParams();
  const via=p.mode==='via', route=p.mode==='route', nLegs=route?p.stops.length+1:via?p.stops+2:p.stops+1, lastName=via?(p.last?H.cityOf(p.last):'your last stop'):'', endName=T.tripType==='open'&&!p.end?'B':H.cityOf(p.end||p.from);
  $('#mcIco').textContent=route?'🗺️':p.end?'🛬':via?'🧭':'🔀';
  if(route){ const nm=(c,i)=>(c==='ANY'?'?':H.cityOf(c))+(p.nights[i]?` ${p.nights[i]}n`:''), open=p.stops.filter(c=>!fixedStop(c)).length, home=!p.end||p.end===p.from;
    $('#mcTitle').textContent=p.anyOrder?`${H.cityOf(p.from)} → ${p.stops.map(nm).join(' · ')} (any order) → ${p.end==='ANY'?'?':endName}`:[H.cityOf(p.from),...p.stops.map(nm),p.end==='ANY'?'?':endName].join(' → ');
    $('#mcSub').innerHTML=`Start in <b>${H.esc(H.cityOf(p.from))}</b>, visit your ${p.stops.length} stop${p.stops.length>1?'s':''} ${p.anyOrder?'in the cheapest order':'in this order'}${open?` (the cheapest fares pick ${open===1?'the open one':'the '+open+' open ones'})`:''}, then fly ${p.end==='ANY'?'on to the cheapest place':home?`home to <b>${H.esc(endName)}</b>`:`to <b>${H.esc(endName)}</b>`}. Every leg is a direct flight.`;
  }
  else {
  $('#mcTitle').textContent=via?`${H.cityOf(p.from)} → ${p.stops===2?'? → ?':'?'} → ${lastName} → ${endName}`:p.stops===1?'One city, one trip':`${p.stops===2?'Two':'Three'} cities, one trip`;
  $('#mcSub').innerHTML=via?`Start in <b>${H.esc(H.cityOf(p.from))}</b>, let the fares pick ${p.stops===1?'a city':'two cities'}${p.must?` (in ${H.esc(H.cityOf(p.must))})`:''}, then spend your last nights in <b>${H.esc(lastName)}</b> and fly ${T.tripType==='open'?`on to <b>${H.esc(endName)}</b>`:`home to ${H.esc(endName)}`}. Every leg is a direct flight.`:`Fly from <b>${H.esc(H.cityOf(T.from))}</b> to ${p.stops===1?'a city, stay a few nights':`${p.stops} cities in a row, a few nights in each`}, then fly home. Every leg is a direct flight, and you always end up back home.`;
  }
  $('#mcWindow').textContent=`Leaving ${H.short(H.parse(p.outFrom<H.fmt(today())?H.fmt(today()):p.outFrom))}–${H.short(H.parse(p.outTo))}, ${p.end==='ANY'?'done':endName!==H.cityOf(p.from)?'in '+endName:'home'} by ${H.nice(H.parse(p.latest))}, ${p.minN}–${p.maxN} nights in each city${p.must?`, visiting ${H.cityOf(p.must)}`:''}. Prices per person, all ${nLegs} flights.`;
  if(mc.loading){ $('#mcPicks').innerHTML=`<div class="loading" style="grid-column:1/-1">${H.esc(mc.msg)}</div>`; $('#mcList').innerHTML=''; return; }
  if(mc.err){ $('#mcPicks').innerHTML=`<div class="empty" style="grid-column:1/-1">${H.esc(mc.err)}</div>`; $('#mcList').innerHTML=''; return; }
  // a search without Ryanair still lists Ryanair (unticked), so it can be ticked back on
  renderAlMs(mc.res?[...mc.res.itineraries.flatMap(it=>it.legs.flatMap(l=>[l,l.alt])),...(p.noRy?[{airline:'FR',src:'ryanair'}]:[])].filter(Boolean):[]);
  const fl=mcTrips(), all=fl.filter(mcVisaOk), nAll=mc.res?mc.res.itineraries.length:0;
  if(!all.length){ $('#mcPicks').innerHTML=`<div class="empty" style="grid-column:1/-1">${mc.note?H.esc(mc.note)+' ':''}${nAll&&!fl.length?`All ${nAll} routes were hidden by the Airlines filter. `:''}${fl.length?`All ${fl.length} routes were hidden by the visa filter. Tick more visa types in the 🛂 Visa filter. `:''}No routes fit these dates. Try more flexibility (±3), a later "come back" date, or fewer nights per city.</div>`; $('#mcList').innerHTML=''; return; }
  // picks: cheapest, then the cheapest with two different cities, then the longest trip under the median price
  const L=mcSorted(), byPrice=[...all].sort((a,b)=>a.total-b.total), picks=[byPrice[0]];
  // a stop the user fixed is shared by every route, so compare only the cities picked by fares
  const free=it=>it.legs.slice(0,via?-2:-1).map(l=>l.to).filter(c=>!route||!p.stops.includes(c));
  const fresh=it=>!picks.some(q=>free(q).some(c=>free(it).includes(c)));
  const second=byPrice.find(fresh); if(second) picks.push(second);
  const med=byPrice[Math.floor(byPrice.length/2)].total;
  const third=[...all].filter(it=>it.total<=med&&fresh(it)).sort((a,b)=>nightsOf(b)-nightsOf(a)||a.total-b.total)[0]; if(third) picks.push(third);
  const labels=['Cheapest route','Another great combo','Longest trip, still cheap'];
  $('#mcPicks').innerHTML=picks.map((it,i)=>`<div class="pick"><span class="rank">#${i+1}</span><span class="badge ${i===1?'b-good':'b-great'}">${labels[i]}</span>
      <h3>${it.stops.map(H.esc).join(' → ')}</h3>${chain(it)}
      <div class="price">${priceFmt(it.total,it.cur)}<span class="hint"> / person</span></div>
      <div class="meta">≈ ${priceFmt(it.total*pax(),it.cur)} for ${pax()} traveller${pax()>1?'s':''} · ${H.count(nightsOf(it),'night')} · ${H.short(H.parse(it.start))} – ${H.short(H.parse(it.end))}</div>
      <div class="mc-legs">${it.legs.map(legLine).join('')}</div>
      <div class="actions"><button class="btn primary sm" data-mcstay="p${i}">🏨 Plan stays</button>${SHARE.btn(mcShare(it),'Share',mcCal(it))}</div></div>`).join('');
  mcShown.p=picks; bindMcStays($('#mcPicks')); WX.fill($('#mcPicks'),picks.flatMap(mcStops)); nameMcLegs(picks);
  renderMcList(L);
}
function renderMcList(L){
  L=L||mcSorted();
  if(!L.length){ $('#mcList').innerHTML='<div class="empty">Nothing matches these filters.</div>'; return; }
  $('#mcList').innerHTML=`<p class="hint">${L.length} route${L.length>1?'s':''}</p>`+L.slice(0,60).map((it,i)=>`<div class="deal mc-row">
      <div style="grid-column:1/3">${chain(it)}<div class="mc-legs compact">${it.legs.map(legLine).join('')}</div></div>
      <div class="amt">${priceFmt(it.total,it.cur)}<small>per person · ${H.count(nightsOf(it),'night')}<br>≈ ${priceFmt(it.total*pax(),it.cur)} total</small>
        <button class="btn ghost sm" style="margin-top:6px" data-mcstay="l${i}">🏨 Stays</button> ${SHARE.btn(mcShare(it),'',mcCal(it))}</div></div>`).join('');
  mcShown.l=L; bindMcStays($('#mcList')); WX.fill($('#mcList'),L.slice(0,60).flatMap(mcStops));
  nameMcLegs(L.slice(0,10));                                         // the first rows of the list, in the order picked
}
const mcShown={p:[],l:[]};
/* the search names the Kiwi.com airlines of the cheapest routes only: name the shown routes' legs too, then draw again.
   Each leg is asked once, and at most 45 a search: with an airline ticked, every named leg that does not fit hides its route
   and brings up the next one, which must not end up asking for every leg of the search */
function nameMcLegs(its){
  const tried=mc.tried=mc.tried||new WeakSet(), room=45-(mc.named||0);
  const L=its.flatMap(it=>it.legs.flatMap(l=>[l,l.alt])).filter(x=>x&&x.src==='kiwi'&&!x.airline&&!tried.has(x)).slice(0,Math.max(0,room));
  if(!L.length||!mc.signal) return; L.forEach(x=>tried.add(x)); mc.named=(mc.named||0)+L.length;
  const key=mc.key; MLEGS.fill([{legs:L}],mc.signal,1).then(()=>{ if(mc.key===key&&isMulti(T.tripType)) renderMulti(); },quiet);   // not on another tab: its Airlines menu is shared
}
function bindMcStays(root){ root.querySelectorAll('[data-mcstay]').forEach(b=>b.onclick=()=>{
  const k=b.dataset.mcstay, it=mcShown[k[0]][+k.slice(1)]; if(!it) return;
  STAYS.start({cities:STAYS.fromLegs(it.legs),flightPP:it.total,cur:it.cur,label:[it.legs[0].from,...it.stops,it.legs[it.legs.length-1].to].join(' → '),
    flights:it.legs.map(l=>({from:l.from,to:l.to,dep:l.dep.slice(0,10),url:legBook(l,true),time:l.dep,arr:l.arr}))}); }); }

/* =====================================================================
   MY FLIGHTS MODE — direct flights the user picked (A→B, B→C, D→A…), the best dates as one trip
   ===================================================================== */
let mine={key:'',res:null,loading:false,msg:'',err:null};
const legsParams=()=>({legs:T.legs||[],start:T.start,end:T.end,flex,gap:T.legGap==null?1:T.legGap,currency:T.currency,noRy:noRyanair});
/* the editable list of flights in the form */
function renderLegRows(list){
  const box=$('#legRows'); box.innerHTML='';
  list.forEach((l,i)=>{ const r=document.createElement('div'); r.className='leg-row';
    r.innerHTML=`<span class="n">${i+1}</span><input data-k="from" placeholder="From, e.g. Nuremberg" aria-label="Flight ${i+1} from"><input data-k="to" placeholder="To, e.g. Rome" aria-label="Flight ${i+1} to">
      <input data-k="day" type="date" title="Optional: fly around this day" aria-label="Flight ${i+1} day (optional)"><button type="button" class="btn ghost sm x" title="Remove this flight">✕</button>`;
    const [fi,ti,di]=r.querySelectorAll('input');
    attachAutocomplete(fi); attachAutocomplete(ti); if(l.from) setAirport(fi,l.from); if(l.to) setAirport(ti,l.to); di.value=l.day||'';
    r.querySelector('.x').onclick=()=>{ const cur=readLegRows(); cur.splice(i,1); renderLegRows(cur.length?cur:[{}]); };
    box.appendChild(r); });
}
/* what the rows hold now, without checking it */
const readLegRows=()=>[...document.querySelectorAll('#legRows .leg-row')].map(r=>{ const [fi,ti,di]=r.querySelectorAll('input');
  return {from:fi.value.trim()?H.codeOf(fi):'',to:ti.value.trim()?H.codeOf(ti):'',day:di.value||null,_f:fi,_t:ti}; });
/* the rows as flights, or null after telling the user what to fix */
function readLegs(){
  const rows=readLegRows().filter(l=>l.from||l.to||l.day);
  if(!rows.length){ H.toast('Add at least one flight'); return null; }
  for(const [i,l] of rows.entries()){
    const bad=c=>!c||c==='ANY'||H.isCountry(c);
    if(bad(l.from)){ H.toast(`Flight ${i+1}: pick the airport you fly from`); l._f.focus(); return null; }
    if(bad(l.to)){ H.toast(`Flight ${i+1}: pick the airport you fly to`); l._t.focus(); return null; }
    if(l.from===l.to){ H.toast(`Flight ${i+1}: from and to are the same`); l._t.focus(); return null; }
  }
  return rows.map(({from,to,day})=>({from,to,day}));
}
/* =====================================================================
   BUILD A ROUTE — the stops after From, in order (a city, a country or 🌍 Anywhere), then where the last flight lands
   ===================================================================== */
function renderRouteRows(list,nights=[]){
  const box=$('#routeRows'); box.innerHTML='';
  list.forEach((c,i)=>{ const r=document.createElement('div'); r.className='route-row';
    r.innerHTML=`<span class="n">${i+1}</span><input data-ac data-anywhere placeholder="🌍 Anywhere, a city or a country" aria-label="Stop ${i+1}">
      <input type="number" class="nights" min="1" max="30" inputmode="numeric" placeholder="nights" title="Nights in this city (empty: the Nights per city range)" aria-label="Nights in stop ${i+1}">
      <button type="button" class="btn ghost sm x" title="Remove this stop" aria-label="Remove stop ${i+1}">✕</button>`;
    const inp=r.querySelector('input'); attachAutocomplete(inp); if(c) setAirport(inp,c); r.querySelector('.nights').value=nights[i]||'';
    r.querySelector('.x').onclick=()=>{ const cur=routeCodes(), nn=routeNightsNow(); cur.splice(i,1); nn.splice(i,1); renderRouteRows(cur.length?cur:['ANY'],nn); };
    box.appendChild(r); });
}
/* an empty stop means Anywhere; typed text that matches nothing gives '' */
const readRouteRows=()=>[...document.querySelectorAll('#routeRows .route-row')].map(row=>{ const el=row.querySelector('input[data-ac]'), ni=row.querySelector('.nights');
  return {code:el.value.trim()?H.codeOf(el):'ANY',el,ni,nights:parseInt(ni.value,10)||null}; });
const routeCodes=()=>readRouteRows().map(r=>r.code);
const routeNightsNow=()=>readRouteRows().map(r=>r.nights&&r.nights>=1&&r.nights<=30?r.nights:null);
/* the stops and the last flight's airport, or null after telling the user what to fix */
function readRoute(from){
  const rows=readRouteRows(), ee=$('#routeEnd'), end=ee.value.trim()?H.codeOf(ee):null, back=end||from;
  for(const [i,r] of rows.entries()){
    if(!r.code){ H.toast(`Stop ${i+1}: pick a city, a country or 🌍 Anywhere`); r.el.focus(); return null; }
    if(r.ni.value.trim()&&!(r.nights>=1&&r.nights<=30)){ H.toast(`Stop ${i+1}: nights from 1 to 30, or leave it empty`); r.ni.focus(); return null; }
    const prev=i?rows[i-1].code:from;
    if(fixedStop(r.code)&&r.code===prev){ H.toast(i?`Stop ${i+1} is the same as stop ${i}`:'Stop 1 is the same as From'); r.el.focus(); return null; }
  }
  if(ee.value.trim()&&(!end||H.isCountry(end))){ H.toast('Last flight back to: pick a city, or 🌍 Anywhere'); ee.focus(); return null; }
  const anyOrder=$('#routeAnyOrder').checked, codes=rows.map(r=>r.code);
  if(anyOrder){ const bad=rows.find((r,i)=>fixedStop(r.code)&&(r.code===from||r.code===back||codes.indexOf(r.code)!==i));
    if(bad){ H.toast(`${H.cityOf(bad.code)} is listed twice, or is where you start or end: remove it`); bad.el.focus(); return null; }
    return {routeStops:codes,routeEnd:end,routeAnyOrder:true,routeNights:routeNightsNow()}; }
  const last=rows[rows.length-1].code;
  if(fixedStop(last)&&last===back){ H.toast(`The last stop is already ${H.cityOf(back)}: remove it, or fly back somewhere else`); rows[rows.length-1].el.focus(); return null; }
  return {routeStops:codes,routeEnd:end,routeAnyOrder:false,routeNights:routeNightsNow()};
}

async function loadLegs(){
  const p=legsParams(), key=JSON.stringify(p); if(mine.key===key) return;
  if(!p.legs.length){ mine={key,res:null,loading:false,msg:'',err:'Add your flights in the form above, then press Search.'}; renderLegs(); return; }
  mine={key,res:null,loading:true,msg:'Starting…',err:null}; renderLegs();
  const signal=NET.begin('legs');
  try{ const r=await LEGS.search({...p,signal},m=>{ if(mine.key===key){ mine.msg=m; renderLegs(); } }); if(mine.key!==key||signal.aborted) return; mine.res=r; }
  catch(e){ if(mine.key!==key||signal.aborted) return; mine.err='Could not load flights. Check your internet connection and try again.'; }
  mine.loading=false; renderLegs();
}
const oneBook=(v,from,to,keep)=>v.src==='kiwi'?kiwiBook(v,from,to,v.day,keep):RYANAIR.bookUrl({from,to,dep:v.day,ret:null,adults:T.adults,children:T.children});
/* links to the Buses and Trains pages for a gap between two flights */
const groundLinks=(a,b,day)=>{ const cc=x=>(AP.byCode(x)||{}).cc||'', q=`?from=${encodeURIComponent(H.cityOf(a))}&to=${encodeURIComponent(H.cityOf(b))}&date=${day}&fc=${cc(a)}&tc=${cc(b)}`;   // the countries: "Venice" is not Venice, Florida
  return `<a href="bus.html${q}">🚌 Buses</a><a href="train.html${q}">🚆 Trains</a>`; };
/* the flights of a package, with the nights in each place and the gaps to cover by train or bus between them */
function legsBody(pk){
  return pk.flights.map((f,i)=>{ const nx=pk.flights[i+1];
    let html=`<div class="mc-leg"><span class="n">${i+1}</span><span>${legAl(f)} ${H.nice(H.parse(f.day))} ${H.time(f.dep)}</span>
      <b>${f.from} → ${f.to}</b><span class="p">${priceFmt(f.price,f.cur)}</span>
      <a target="_blank" rel="noopener" title="${bookTitle(f)}" href="${H.esc(oneBook(f,f.from,f.to))}">Book ↗</a></div>`;
    if(nx){ const n=H.diff(H.parse(f.day),H.parse(nx.day)), nights=`${n} night${n===1?'':'s'}`;
      html+=f.to===nx.from?`<div class="leg-ground">🛏️ ${nights} in ${H.esc(H.cityOf(f.to))}</div>`
        :`<div class="leg-ground">🚆 ${nights}: ${H.esc(H.cityOf(f.to))} → ${H.esc(H.cityOf(nx.from))} by train or bus${groundLinks(f.to,nx.from,f.day)}</div>`; }
    return html; }).join('');
}
/* share or add to a calendar: the flights of a package (a gap between two of them is a train or a bus) */
const legsShare=pk=>{ const F=pk.flights; return SHARE.trip({legs:F.map(f=>({from:f.from,to:f.to,dep:f.day,url:oneBook(f,f.from,f.to,true)})),
  nights:H.diff(H.parse(F[0].day),H.parse(F[F.length-1].day)),pp:pk.total,cur:pk.cur}); };
const legsCal=pk=>CAL.make(pk.flights.map(f=>dayFlight(f,f.from,f.to,f.day,oneBook(f,f.from,f.to,true))));
/* 🏨: a stay where each flight lands, until the next flight (a train or bus gap: in the city the flight landed in).
   A single flight: as many nights as the trip's dates */
function legsStays(pk){
  const F=pk.flights, at=f=>fareDay(f,f.day), ci=landDay(F[0],F[0].day);
  const cities=F.length>1?STAYS.fromLegs(F.map(f=>({to:f.to,dep:at(f)?f.dep:f.day,arr:at(f)?f.arr:null}))):[STAYS.city(F[0].to,ci,stayEnd(ci))];
  STAYS.start({cities,flightPP:pk.total,cur:pk.cur,label:F.map(f=>`${f.from} → ${f.to}`).join(' · '),
    flights:F.map(f=>({from:f.from,to:f.to,dep:f.day,url:oneBook(f,f.from,f.to,true),time:at(f)?f.dep:null,arr:at(f)?f.arr:null}))});
}
function renderLegs(){
  const p=legsParams(), L=p.legs;
  $('#legsTitle').textContent=L.length?L.map(l=>`${l.from}→${l.to}`).join(' · '):'My flights';
  $('#legsSub').textContent=`${L.length} direct flight${L.length===1?'':'s'}, in order, at least ${p.gap} night${p.gap===1?'':'s'} between two flights. First flight around ${H.short(H.parse(p.start))}, last around ${H.short(H.parse(p.end))} (± ${p.flex} day${p.flex===1?'':'s'}). Prices per person.`;
  const box=(cls,txt)=>{ $('#legsPicks').innerHTML=`<div class="${cls}" style="grid-column:1/-1">${H.esc(txt)}</div>`; };
  if(mine.loading) return box('loading',mine.msg);
  if(mine.err) return box('empty',mine.err);
  if(!mine.res) return box('empty','Press Search to find dates.');
  const r=mine.res;
  if(r.note) return box('empty',r.note);
  if(r.missing.length) return box('empty',`No direct flight found for ${r.missing.map(i=>`${L[i].from} → ${L[i].to}`).join(', ')} on these dates. Try other dates, more flexibility, or a nearby airport.`);
  if(!r.packages.length) return box('empty','The flights do not fit in order with these dates. Try fewer nights between flights, more flexibility, or a longer trip.');
  $('#legsPicks').innerHTML=r.packages.map((pk,i)=>`<div class="pick"><span class="rank">#${i+1}</span><span class="badge ${i?'b-good':'b-great'}">${pk.label}</span>
      <h3>${H.short(H.parse(pk.flights[0].day))} – ${H.short(H.parse(pk.flights[pk.flights.length-1].day))}</h3>
      <div class="price">${priceFmt(pk.total,pk.cur)}<span class="hint"> / person, ${pk.flights.length} flight${pk.flights.length>1?'s':''}</span></div>
      <div class="meta">≈ ${priceFmt(pk.total*pax(),pk.cur)} for ${pax()} traveller${pax()>1?'s':''}</div>
      <div class="mc-legs">${legsBody(pk)}</div>
      <div class="actions"><button class="btn primary sm" data-legstay="${i}">🏨 Plan stays</button>${SHARE.btn(legsShare(pk),'Share',legsCal(pk))}</div></div>`).join('');
  $('#legsPicks').querySelectorAll('[data-legstay]').forEach(b=>b.onclick=()=>{ const pk=r.packages[+b.dataset.legstay]; if(pk) legsStays(pk); });
}

/* =====================================================================
   MEET-UP MODE — you and a friend fly from two cities to one place, then each flies home
   ===================================================================== */
let meet={key:'',res:null,loading:false,msg:'',err:null};
const meetParams=()=>({a:T.from,b:T.meetFrom||null,to:T.to||'ANY',start:T.start,end:T.end,flex,currency:T.currency,noRy:noRyanair,max:10});
async function loadMeet(){
  const p=meetParams(), key=JSON.stringify(p); if(meet.key===key) return;
  if(!p.b){ meet={key,res:null,loading:false,msg:'',err:'Pick the city your friend flies from in the form above, then press Search.'}; renderMeet(); return; }
  meet={key,res:null,loading:true,msg:'Starting…',err:null}; renderMeet();
  const signal=NET.begin('meet');
  try{ const r=await MEET.search({...p,signal},m=>{ if(meet.key===key){ meet.msg=m; renderMeet(); } }); if(meet.key!==key||signal.aborted) return; meet.res=r; }
  catch(e){ if(meet.key!==key||signal.aborted) return; meet.err='Could not load flights. Check your internet connection and try again.'; }
  meet.loading=false; renderMeet();
}
const meetBook=(v,from,to)=>v.src==='kiwi'?kiwiBook(v,from,to,v.day,false,1,0):RYANAIR.bookUrl({from,to,dep:v.day,ret:null,adults:1,children:0});   // one traveller each
/* who: 'a' (first home city) or 'b' (second); the badge shows the home city's first letter, or 1/2 when both start alike */
const meetTag=who=>{ const p=meetParams(), a=H.cityOf(p.a)[0]||'1', b=H.cityOf(p.b||'')[0]||'2'; return a.toUpperCase()===b.toUpperCase()?(who==='a'?'1':'2'):(who==='a'?a:b).toUpperCase(); };
const meetLeg=(who,v,from,to)=>`<div class="mc-leg"><span class="n"${who==='b'?' style="background:var(--good)"':''} title="${H.esc(H.cityOf(who==='b'?meetParams().b:meetParams().a))}">${meetTag(who)}</span>
  <span>${legAl(v)} ${H.nice(H.parse(v.day))} ${H.time(v.dep)}</span><b>${from} → ${to}</b><span class="p">${priceFmt(v.price,v.cur)}</span>
  <a target="_blank" rel="noopener" title="${bookTitle(v)}" href="${H.esc(meetBook(v,from,to))}">Book ↗</a></div>`;
const meetLegs=c=>{ const p=meetParams(); return meetLeg('a',c.a.out,p.a,c.dest)+meetLeg('b',c.b.out,p.b,c.dest)+meetLeg('a',c.a.back,c.dest,p.a)+meetLeg('b',c.b.back,c.dest,p.b); };
/* who pays what: each home city's two flights */
const meetSplit=c=>{ const p=meetParams(); return `${H.esc(H.cityOf(p.a))}: <b>${priceFmt(c.a.out.price+c.a.back.price,c.cur)}</b> · ${H.esc(H.cityOf(p.b))}: <b>${priceFmt(c.b.out.price+c.b.back.price,c.cur)}</b>`; };
function meetGapText(c){ if(!c.gap) return 'Same days ✓';
  const bN=H.cityOf(meetParams().b), w=(g,what)=>g?`From ${bN}: ${what} ${Math.abs(g)} day${Math.abs(g)>1?'s':''} ${g>0?'later':'earlier'}`:'';
  return [w(c.gapOut,'arrive'),w(c.gapBack,'fly home')].filter(Boolean).join(' · '); }
const meetCity=c=>`${H.flag((AP.byCode(c.dest)||{}).cc)} ${H.esc(H.cityOf(c.dest))} <span title="${H.esc(VISA.info(c.dest).label)}">${VISA.info(c.dest).icon}</span>`;
const meetSpan=c=>{ const f=c.a.out.day>c.b.out.day?c.a.out.day:c.b.out.day, t=c.a.back.day<c.b.back.day?c.a.back.day:c.b.back.day;
  return `${c.together} night${c.together>1?'s':''} together · ${H.short(H.parse(f))} – ${H.short(H.parse(t))}`; };
/* 🏨: one place for both of you, from the first one landing to the last flight home (one traveller from each city) */
function meetStays(c){
  const p=meetParams(), ins=[landDay(c.a.out,c.a.out.day),landDay(c.b.out,c.b.out.day)].sort(), outs=[c.a.back.day,c.b.back.day].sort();
  const fl=(v,from,to)=>({from,to,dep:v.day,url:v.src==='kiwi'?kiwiBook(v,from,to,v.day,true,1,0):meetBook(v,from,to),time:fareDay(v,v.day)?v.dep:null,arr:fareDay(v,v.day)?v.arr:null});
  STAYS.start({cities:[STAYS.city(c.dest,ins[0],outs[1])],flightPP:c.total/2,cur:c.cur,party:{adults:2,children:0},
    label:`${H.cityOf(p.a)} + ${H.cityOf(p.b)} → ${H.cityOf(c.dest)}`,
    flights:[fl(c.a.out,p.a,c.dest),fl(c.b.out,p.b,c.dest),fl(c.a.back,c.dest,p.a),fl(c.b.back,c.dest,p.b)]});
}
const meetShown={p:[],l:[]};
function bindMeetStays(root){ root.querySelectorAll('[data-meetstay]').forEach(b=>b.onclick=()=>{ const k=b.dataset.meetstay, c=meetShown[k[0]][+k.slice(1)]; if(c) meetStays(c); }); }
function meetFiltered(){
  if(!meet.res) return [];
  const q=AP.norm($('#meetQ').value.trim()), g=$('#meetGap').value, max=parseFloat($('#meetMax').value);
  return meet.res.results.filter(c=>VISA.pass(c.dest)&&(g===''||(Math.abs(c.gapOut)<=+g&&Math.abs(c.gapBack)<=+g))&&(isNaN(max)||c.total<=max)
    &&(!q||AP.norm(H.cityOf(c.dest)+' '+((AP.byCode(c.dest)||{}).country||'')+' '+c.dest).includes(q)));
}
function renderMeet(){
  const p=meetParams(), aN=H.cityOf(p.a), bN=p.b?H.cityOf(p.b):'your friend', anyD=!p.to||p.to==='ANY';
  $('#meetTitle').textContent=`${aN} + ${p.b?bN:'?'} → ${anyD?'?':H.cityOf(p.to)}`;
  $('#meetSub').innerHTML=`From <b>${H.esc(aN)}</b> and <b>${H.esc(bN)}</b>, you meet ${anyD?'in the cheapest cities you can both reach with a direct flight':H.isCountry(p.to)?`in the cheapest cities of <b>${H.esc(H.cityOf(p.to))}</b> you can both reach with a direct flight`:`in <b>${H.esc(H.cityOf(p.to))}</b>`} around ${H.short(H.parse(p.start))} and each flies home around ${H.short(H.parse(p.end))}. Same days first${p.flex?`, then up to ${p.flex} day${p.flex>1?'s':''} apart`:''}. Prices per person.`;
  const box=(cls,txt)=>{ $('#meetPicks').innerHTML=`<div class="${cls}" style="grid-column:1/-1">${H.esc(txt)}</div>`; $('#meetList').innerHTML=''; };
  if(meet.loading) return box('loading',meet.msg);
  if(meet.err) return box('empty',meet.err);
  if(!meet.res) return box('empty','Press Search to find plans.');
  const base=meet.res.results.filter(c=>VISA.pass(c.dest));
  if(!base.length) return box('empty',`${meet.res.note?meet.res.note+' ':''}${meet.res.results.length?'Every plan was hidden by the visa filter. ':''}No plans fit these dates. Try more flexibility (± 2), other dates${anyD?'':', or 🌍 Anywhere as the meeting place'}.`);
  // picks: cheapest on the same days, cheapest overall, then the cheapest same-day plan in another city
  const byPrice=[...base].sort((x,y)=>x.total-y.total), same=byPrice.filter(c=>!c.gap), picks=[], labels=[];
  if(same[0]){ picks.push(same[0]); labels.push('Same days, cheapest'); }
  if(byPrice[0]!==same[0]){ picks.push(byPrice[0]); labels.push('Cheapest overall'); }
  const other=same.find(c=>!picks.some(q=>q.dest===c.dest)); if(other){ picks.push(other); labels.push('Same days, another city'); }
  $('#meetPicks').innerHTML=picks.map((c,i)=>`<div class="pick"><span class="rank">#${i+1}</span><span class="badge ${c.gap?'b-good':'b-great'}">${labels[i]}</span>
      <h3>${meetCity(c)}</h3><div class="meta">${H.esc(meetGapText(c))}<br>${meetSpan(c)}</div>
      <div class="price">${priceFmt(c.total,c.cur)}<span class="hint"> total, 4 flights</span></div><div class="meta">${meetSplit(c)}</div>
      <div class="mc-legs">${meetLegs(c)}</div>
      <div class="actions"><button class="btn primary sm" data-meetstay="p${i}">🏨 Plan stays</button></div></div>`).join('');
  meetShown.p=picks; bindMeetStays($('#meetPicks'));
  renderMeetList();
}
function renderMeetList(){
  const L=meetFiltered();
  if(!L.length){ $('#meetList').innerHTML='<div class="empty">Nothing matches these filters.</div>'; return; }
  $('#meetList').innerHTML=`<p class="hint">${L.length} plan${L.length>1?'s':''}</p>`+L.slice(0,60).map((c,i)=>`<div class="deal mc-row">
      <div style="grid-column:1/3"><b>${meetCity(c)}</b> · ${H.esc(meetGapText(c))}<div class="mc-legs compact">${meetLegs(c)}</div></div>
      <div class="amt">${priceFmt(c.total,c.cur)}<small>total<br>${meetSplit(c)}<br>${meetSpan(c)}</small>
        <button class="btn ghost sm" style="margin-top:6px" data-meetstay="l${i}">🏨 Stays</button></div></div>`).join('');
  meetShown.l=L; bindMeetStays($('#meetList'));
}

/* =====================================================================
   FARE CALENDAR — week strip / month grid with the lowest fare per day
   ===================================================================== */
const cal={view:H.load('calView','week'),route:'',outAnchor:null,backAnchor:null,outMonth:null,backMonth:null,data:{},loaded:new Set(),pending:new Set(),failed:new Set()};
const WD=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
function priceFmt(n,cur){ try{ return new Intl.NumberFormat('en',{style:'currency',currency:cur||T.currency,maximumFractionDigits:0}).format(n); }catch(e){ return H.money(n,cur); } }
const legKey=(a,b)=>`${a}-${b}-${T.currency}-${T.direct?1:0}-${T.cabin}`;

/* make sure the months covering `dates` are loaded for leg a→b */
function ensureMonths(a,b,dates){
  const k=legKey(a,b); cal.data[k]=cal.data[k]||{};
  const months=[...new Set(dates.map(d=>d.slice(0,7)))].filter(m=>!cal.loaded.has(k+m)&&!cal.pending.has(k+m)&&!cal.failed.has(k+m));
  if(!months.length) return;
  months.forEach(m=>{ cal.pending.add(k+m); const pend=cal.pending;   // one month per call: a month that fails must not hide behind one that loaded
    const last=H.fmt(new Date(+m.slice(0,4),+m.slice(5,7),0));   // the month's last day
    FARES.perDay(a,b,[m+'-01'],T.currency,!!T.direct,undefined,{kiwi:[m+'-01',last],cabin:T.cabin}).then(res=>{
      if(pend!==cal.pending) return;   // a Search started over meanwhile: this answer is for a calendar that is gone
      const failed=!!res[NET.FAILED];   // timed out: show "try again", not "no flight"
      Object.assign(cal.data[k]=cal.data[k]||{},res); cal.pending.delete(k+m); (failed?cal.failed:cal.loaded).add(k+m); renderCal(); }); });
}
function dayInfo(a,b,ds){
  const k=legKey(a,b), m=ds.slice(0,7);
  if(H.parse(ds)<today()) return {state:'past'};
  if(cal.failed.has(k+m)) return {state:'err'};
  if(!cal.loaded.has(k+m)) return {state:'load'};
  const p=fareOf((cal.data[k]||{})[ds]); return p?{state:'ok',price:p.price,cur:p.cur,dep:p.dep,arr:p.arr,airline:p.airline||'FR',alName:p.alName,stops:p.stops||0,link:p.link||null,at:p.at,src:p.src||'ryanair'}:{state:'none'};
}
function dayBtn(a,b,ds,sel,disabled,extra=''){
  const d=H.parse(ds), info=dayInfo(a,b,ds);
  const pr=info.state==='ok'?`<span class="pr">${priceFmt(info.price,info.cur)}</span><span class="dal">${H.alLogo(info.airline)}${info.stops?`<i>${H.count(info.stops,'stop')}</i>`:''}</span>`:info.state==='load'?'<span class="pr load"></span>':info.state==='err'?'<span class="pr none" title="Prices could not load">?</span>':`<span class="pr none" title="${info.state==='past'?'':'No flight'}">${info.state==='past'?'':'–'}</span>`;
  return `<button type="button" class="day${ds===sel?' sel':''}${extra}" data-d="${ds}" ${disabled||info.state==='past'?'disabled':''}>
    <span class="dw">${H.dow(d)}</span><span class="dd">${d.getDate()}<span class="mo"> ${d.toLocaleDateString('en-GB',{month:'short'})}</span></span>${pr}</button>`;
}

/* a month that timed out shows "?" and a retry link instead of pretending there are no flights */
const retryNote=infos=>infos.some(i=>i.state==='err')?'<div class="cal-err">Some prices could not load. <button type="button" data-retry>Try again</button></div>':'';
function bindRetry(el){ const b=el.querySelector('[data-retry]'); if(b) b.onclick=()=>{ cal.failed.clear(); renderCal(); }; }
/* horizontal swipe on touch screens: dir -1 = back, +1 = forward */
function swipe(el,fn){ if(!el) return; let x0=null,y0=0;
  el.addEventListener('touchstart',e=>{ x0=e.touches[0].clientX; y0=e.touches[0].clientY; },{passive:true});
  el.addEventListener('touchend',e=>{ if(x0===null) return; const dx=e.changedTouches[0].clientX-x0, dy=e.changedTouches[0].clientY-y0; x0=null;
    if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5) fn(dx<0?1:-1); },{passive:true}); }

function renderStrip(el,a,b,sel,anchor,minDate,which){
  const days=Array.from({length:7},(_,i)=>H.fmt(H.add(H.parse(anchor),i-3)));
  ensureMonths(a,b,days);
  const infos=days.map(ds=>dayInfo(a,b,ds)), priced=infos.filter(i=>i.state==='ok').map(i=>i.price), low=priced.length?Math.min(...priced):null;
  const canBack=H.add(H.parse(anchor),-3)>today();
  el.innerHTML=`<div class="strip"><button type="button" class="navb" data-shift="-7" ${canBack?'':'disabled'} aria-label="Previous week">‹</button>
    <div class="days">${days.map((ds,i)=>dayBtn(a,b,ds,sel,minDate&&ds<=minDate,(infos[i].state==='ok'&&infos[i].price===low)?' low':'')).join('')}</div>
    <button type="button" class="navb" data-shift="7" aria-label="Next week">›</button></div>${retryNote(infos)}`;
  const shift=n=>{ if(n<0&&!canBack) return; cal[which+'Anchor']=H.fmt(H.add(H.parse(anchor),n)); renderCal(); };
  el.querySelectorAll('[data-shift]').forEach(btn=>btn.onclick=()=>shift(+btn.dataset.shift));
  swipe(el.querySelector('.days'),dir=>shift(7*dir));
  bindRetry(el);
  el.querySelectorAll('.day[data-d]').forEach(btn=>btn.onclick=()=>pickDay(which,btn.dataset.d));
}

function renderMonth(el,a,b,sel,month,minDate,which,rangeFrom,rangeTo){
  const first=H.parse(month+'-01'), n=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  const days=Array.from({length:n},(_,i)=>H.fmt(H.add(first,i)));
  ensureMonths(a,b,days);
  const prices=days.map(ds=>dayInfo(a,b,ds)).filter(i=>i.state==='ok').map(i=>i.price).sort((x,y)=>x-y);
  const q1=prices[Math.floor(prices.length/3)], q2=prices[Math.floor(prices.length*2/3)];
  const tierOf=p=>(p<=q1?' t1':p<=q2?' t2':' t3')+(p===prices[0]?' low':'');
  const infos=days.map(ds=>dayInfo(a,b,ds));
  const lead=(first.getDay()+6)%7;
  const prevOk=new Date(first.getFullYear(),first.getMonth(),1)>new Date(today().getFullYear(),today().getMonth(),1);
  el.innerHTML=`<div class="month"><div class="mh"><button type="button" data-m="-1" ${prevOk?'':'disabled'}>‹</button>
      <b>${first.toLocaleDateString('en-GB',{month:'long',year:'numeric'})}</b><button type="button" data-m="1">›</button></div>
    <div class="mgrid">${WD.map(w=>`<div class="wd">${w}</div>`).join('')}${'<div class="blank"></div>'.repeat(lead)}
    ${days.map(ds=>{ const i=dayInfo(a,b,ds); const inr=rangeFrom&&rangeTo&&ds>rangeFrom&&ds<rangeTo?' inrange':'';
      return dayBtn(a,b,ds,sel,minDate&&ds<=minDate,(i.state==='ok'?tierOf(i.price):'')+inr); }).join('')}</div>
    ${prices.length>1?`<div class="cal-legend"><span><i class="t1"></i>Cheaper</span><span><i class="t2"></i>Average</span><span><i class="t3"></i>Pricier</span><span>★ Lowest ${priceFmt(prices[0])}</span></div>`:''}
    ${retryNote(infos)}</div>`;
  const go=n=>{ if(n<0&&!prevOk) return; const d=new Date(first.getFullYear(),first.getMonth()+n,1); cal[which+'Month']=H.fmt(d).slice(0,7); renderCal(); };
  el.querySelectorAll('[data-m]').forEach(btn=>btn.onclick=()=>go(+btn.dataset.m));
  swipe(el.querySelector('.mgrid'),go);
  bindRetry(el);
  el.querySelectorAll('.day[data-d]').forEach(btn=>btn.onclick=()=>pickDay(which,btn.dataset.d));
}

function pickDay(which,ds){
  const f=$('#f'); const patch={};
  if(which==='out'){
    patch.start=ds; cal.outAnchor=ds;
    if(T.tripType==='rt' && T.end<=ds){ const n=Math.max(1,H.diff(H.parse(T.start),H.parse(T.end))); patch.end=H.fmt(H.add(H.parse(ds),n)); cal.backAnchor=patch.end; cal.backMonth=patch.end.slice(0,7); }
  } else { patch.end=ds; cal.backAnchor=ds; }
  patch.chosen=null;   // a deal's dates picked before are not this trip's: Hotels takes these
  H.setTrip(patch); f.start.value=H.trip().start; f.end.value=H.trip().end;
  selected=null; $('#detail').classList.remove('show'); render();
}

function renderCal(){
  if(H.isDealMode(T)) return;
  const route=`${T.from}-${T.to}-${T.currency}`;
  if(cal.route!==route){ cal.route=route; cal.outAnchor=T.start; cal.backAnchor=T.end; cal.outMonth=T.start.slice(0,7); cal.backMonth=T.end.slice(0,7); }
  // bring the selected day into view only when the selection itself changes,
  // so the ‹ › week arrows can still browse away from it
  if(cal.lastStart!==T.start){ if(Math.abs(H.diff(H.parse(cal.outAnchor),H.parse(T.start)))>3) cal.outAnchor=T.start; cal.outMonth=T.start.slice(0,7); cal.lastStart=T.start; }
  if(cal.lastEnd!==T.end){ if(Math.abs(H.diff(H.parse(cal.backAnchor),H.parse(T.end)))>3) cal.backAnchor=T.end; cal.backMonth=T.end.slice(0,7); cal.lastEnd=T.end; }
  const rt=T.tripType==='rt';
  document.querySelectorAll('#calView button').forEach(b=>b.classList.toggle('on',b.dataset.v===cal.view));
  $('#legOutRoute').textContent=`${H.cityOf(T.from)} (${T.from}) → ${H.cityOf(T.to)} (${T.to})`;
  $('#legBackRoute').textContent=`${H.cityOf(T.to)} (${T.to}) → ${H.cityOf(T.from)} (${T.from})`;
  $('#legBack').classList.toggle('hidden',!rt); $('#legs').classList.toggle('mview',cal.view==='month');
  if(cal.view==='week'){
    renderStrip($('#calOut'),T.from,T.to,T.start,cal.outAnchor,null,'out');
    if(rt) renderStrip($('#calBack'),T.to,T.from,T.end,cal.backAnchor,T.start,'back');
  }else{
    renderMonth($('#calOut'),T.from,T.to,T.start,cal.outMonth,null,'out',null,null);
    if(rt) renderMonth($('#calBack'),T.to,T.from,T.end,cal.backMonth,T.start,'back',T.start,T.end);
  }
  // summary bar
  const o=dayInfo(T.from,T.to,T.start), b=rt?dayInfo(T.to,T.from,T.end):null;
  const okO=o.state==='ok', okB=!rt||(b&&b.state==='ok'), loading=o.state==='load'||(b&&b.state==='load');
  const pp=okO&&okB?o.price+(b&&b.state==='ok'?b.price:0):null, cur=(okO&&o.cur)||T.currency;
  const nights=rt?H.diff(H.parse(T.start),H.parse(T.end)):null;
  const q=opts(T.start,rt?T.end:null);
  const sumAl=[...new Set([o,b].filter(x=>x&&x.state==='ok').map(x=>x.airline))];
  const allRyan=o.src==='ryanair'&&(!rt||(b&&b.src==='ryanair'));
  const legBtn=(x,i)=>!x||x.state!=='ok'?'':x.src==='ryanair'
    ?`<a class="btn primary sm" target="_blank" rel="noopener" href="${H.esc(RYANAIR.bookUrl(i?{from:T.to,to:T.from,dep:T.end,ret:null,adults:T.adults,children:T.children}:{from:T.from,to:T.to,dep:T.start,ret:null,adults:T.adults,children:T.children}))}">${i?'Return':'Outbound'} on Ryanair ↗</a>`
    :(u=>u?`<a class="btn primary sm" target="_blank" rel="noopener" href="${H.esc(u)}">${i?'Return':'Outbound'}${x.src==='kiwi'?' on Kiwi.com':''} ↗</a>`:'')(fareBook(x,i?T.to:T.from,i?T.from:T.to,i?T.end:T.start));
  $('#calSum').innerHTML=`
    <div class="it" style="flex-direction:row;align-items:center;gap:8px">${sumAl.map(x=>H.alLogo(x)).join('')}<div class="it"><small>Airline</small><b>${H.esc(sumAl.map(x=>AIRLINES[x]||x).join(' + ')||'—')}</b></div></div>
    <div class="it"><small>Departure</small><b>${H.nice(H.parse(T.start))}${okO?' · '+H.time(o.dep):''}</b></div>
    ${rt?`<div class="it"><small>Return</small><b>${H.nice(H.parse(T.end))}${b&&b.state==='ok'?' · '+H.time(b.dep):''}</b></div><div class="it"><small>Stay</small><b>${H.count(nights,'night')}</b></div>`:''}
    <div class="it wx-it"><small>Weather</small><b>${WX.badge({dest:T.to,dep:T.start,ret:rt?T.end:null})}</b></div>
    <div class="it"><small>${pp!=null?`Per person ${priceFmt(pp,cur)}`:'Lowest price'}</small>
      <span class="tot">${pp!=null?priceFmt(pp*pax(),cur):loading?'…':'—'}</span>
      <small style="opacity:.8;text-transform:none;letter-spacing:0">${pp!=null?`total for ${pax()} traveller${pax()>1?'s':''}`:loading?'loading prices':'no fare found that day; compare on other sites →'}</small></div>
    <div class="row">
      ${pp!=null&&allRyan?`<a class="btn primary sm" target="_blank" rel="noopener" href="${H.esc(RYANAIR.bookUrl(q))}">Book on Ryanair ↗</a>`:pp!=null?[o,b].map(legBtn).join(''):''}
      <a class="btn ghost sm" target="_blank" rel="noopener" href="${H.esc(FLIGHT_SITES[0].url(q))}">Google Flights ↗</a>
      <a class="btn ghost sm" target="_blank" rel="noopener" href="${H.esc(FLIGHT_SITES[1].url(q))}">Skyscanner ↗</a>
      <button class="btn ghost sm" id="calStays" title="Plan where to stay on these dates">🏨 Stays</button>
      ${SHARE.btn(SHARE.flight({from:T.from,to:T.to,dep:T.start,ret:rt?T.end:null,pp,cur,url:pp!=null&&allRyan?RYANAIR.bookUrl(q):FLIGHT_SITES[0].url(q)}),'Share',
        CAL.make([[o,T.from,T.to,T.start],rt&&[b,T.to,T.from,T.end]].filter(Boolean).map(([x,f,t,d])=>{ const ok=x&&x.state==='ok';
          return dayFlight(ok?x:null,f,t,d,ok&&x.src==='ryanair'?RYANAIR.bookUrl({from:f,to:t,dep:d,ret:null,adults:T.adults,children:T.children})
            :ok&&x.src==='kiwi'?kiwiBook(x,f,t,d,true):FLIGHT_SITES[0].url({...q,from:f,to:t,dep:d,ret:null})); })))}
    </div>`;
  WX.fill($('#calSum'),[{dest:T.to,dep:T.start,ret:rt?T.end:null}]);
  const cs=$('#calStays'); if(cs) cs.onclick=()=>{ const ci=landDay(okO?o:null,T.start);   // one way: as many nights as the trip's dates
    STAYS.start({cities:[STAYS.city(T.to,ci,stayEnd(ci,rt?T.end:null))],flightPP:pp,cur,label:`${T.from} → ${H.cityOf(T.to)}`,
    flights:pp!=null&&allRyan?[{from:T.from,to:T.to,dep:T.start,ret:rt?T.end:null,url:RYANAIR.bookUrl(q)}]
      :[[o,T.from,T.to,T.start],rt&&[b,T.to,T.from,T.end]].filter(Boolean).map(([x,f,t,d])=>{ const ok=x&&x.state==='ok';   // a saved plan keeps Kiwi's search: its exact link ends after an hour
        return {from:f,to:t,dep:d,time:ok?x.dep:null,arr:ok?x.arr:null,url:ok&&x.src==='ryanair'?RYANAIR.bookUrl({from:f,to:t,dep:d,ret:null,adults:T.adults,children:T.children})
          :ok&&x.src==='kiwi'?kiwiBook(x,f,t,d,true):ok&&fareBook(x,f,t,d)||FLIGHT_SITES[0].url({...q,from:f,to:t,dep:d,ret:null})}; })}); };
}

/* =====================================================================
   page
   ===================================================================== */
/* stop the searches of the modes that are not on screen (they would keep the connection busy);
   forget their key so coming back to that mode searches again */
function stopOthers(keep){
  if(keep!=='any'&&any.loading){ NET.cancel('any'); any.key=''; any.loading=false; }
  if(keep!=='live'&&live.loading){ NET.cancel('live'); live.key=''; live.loading=false; }
  if(keep!=='mc'&&mc.loading){ NET.cancel('mc'); mc.key=''; mc.loading=false; }
  if(keep!=='meet'&&meet.loading){ NET.cancel('meet'); meet.key=''; meet.loading=false; }
  if(keep!=='legs'&&mine.loading){ NET.cancel('legs'); mine.key=''; mine.loading=false; }
}
/* forget the last searches, so the next render asks again (cached answers still make it quick) */
/* Search: everything is asked again (Ryanair per-day fares younger than 10 minutes still come from memory, so it stays quick) */
let searchedAt=Date.now();
function searchAgain(){ any.key=''; live.key=''; mc.key=''; meet.key=''; mine.key=''; cal.data={}; cal.loaded=new Set(); cal.pending=new Set(); cal.failed.clear();
  [liveRes,liveMiss].forEach(m=>Object.keys(m).forEach(k=>delete m[k])); searchedAt=Date.now(); }   // Google's live prices are asked again too, not shown from before
const quiet=e=>{ if(!/cancelled/.test(e&&e.message)) console.warn(e); };   // a superseded search is not an error
function render(){
  T=H.trip(); flex=T.flex; tripType=T.tripType;
  const isMc=isMulti(T.tripType), isMeet=T.tripType==='meet';
  $('#multiMode').classList.toggle('hidden',!isMc); $('#meetMode').classList.toggle('hidden',!isMeet); $('#legsMode').classList.toggle('hidden',T.tripType!=='legs');
  if(T.tripType==='legs'){
    $('#anyMode').classList.add('hidden'); $('#routeMode').classList.add('hidden');
    const L=T.legs||[];
    $('#routeTitle').innerHTML=L.length?L.map(l=>`${H.esc(H.cityOf(l.from))} <em>→</em> ${H.esc(H.cityOf(l.to))}`).join('<em>,</em> '):'Your own <em>flights</em>';
    $('#routeSub').textContent=`${H.nice(H.parse(T.start))} – ${H.nice(H.parse(T.end))} · ±${H.count(T.flex,'day')} · ${L.length} flight${L.length===1?'':'s'}`;
    stopOthers('legs'); renderLegs(); loadLegs().catch(quiet); return;
  }
  if(isMeet){
    $('#anyMode').classList.add('hidden'); $('#routeMode').classList.add('hidden');
    $('#routeTitle').innerHTML=`${H.esc(H.cityOf(T.from))} <em>+</em> ${H.esc(T.meetFrom?H.cityOf(T.meetFrom):'friend')} <em>→</em> ${T.to&&T.to!=='ANY'?H.esc(H.cityOf(T.to)):'anywhere 🌍'}`;
    $('#routeSub').textContent=`${H.nice(H.parse(T.start))} – ${H.nice(H.parse(T.end))} · ±${H.count(T.flex,'day')} · each flies home`;
    stopOthers('meet'); renderMeet(); loadMeet().catch(quiet); return;
  }
  if(isMc){
    $('#anyMode').classList.add('hidden'); $('#routeMode').classList.add('hidden');
    $('#routeTitle').innerHTML=T.tripType==='route'?(T.routeAnyOrder?'🔀 ':'')+[H.esc(H.cityOf(T.from)),...(T.routeStops||['ANY']).map(c=>c==='ANY'?'?':H.esc(H.cityOf(c))),T.routeEnd==='ANY'?'?':H.esc(T.routeEnd?H.cityOf(T.routeEnd):'home')].join(' <em>→</em> ')
      :isVia(T.tripType)?`${H.esc(H.cityOf(T.from))} <em>→ ? →</em> ${H.esc(T.viaLast?H.cityOf(T.viaLast):'last stop')} <em>→</em> ${T.tripType==='open'?H.esc(T.viaEnd?H.cityOf(T.viaEnd):'B'):'home'}`:`${H.esc(H.cityOf(T.from))} <em>→ ${T.mcCities||2} cit${(T.mcCities||2)===1?'y':'ies'} →</em> home`;
    $('#routeSub').textContent=`${H.nice(H.parse(T.start))} – ${H.nice(H.parse(T.end))} · ±${H.count(T.flex,'day')} · ${T.adults} adult${T.adults>1?'s':''}${T.children?' + '+T.children+(T.children>1?' children':' child'):''}`;
    stopOthers('mc'); renderMulti(); loadMulti().catch(quiet); return;
  }
  const isAny=H.isDealMode(T);
  $('#anyMode').classList.toggle('hidden',!isAny); $('#routeMode').classList.toggle('hidden',isAny);
  $('#routeTitle').innerHTML=T.from==='ANY'?`anywhere 🌍 <em>→</em> ${H.esc(H.cityOf(T.to))}`:T.to==='ANY'?`${H.esc(H.cityOf(T.from))} <em>→</em> anywhere 🌍`:`${H.esc(H.cityOf(T.from))} <em>→</em> ${H.esc(H.cityOf(T.to))}`;
  $('#routeSub').textContent=`${H.nice(H.parse(T.start))}${T.tripType==='rt'?' – '+H.nice(H.parse(T.end)):' (one way)'} · ±${H.count(T.flex,'day')} · ${T.adults} adult${T.adults>1?'s':''}${T.children?' + '+T.children+(T.children>1?' children':' child'):''}`;
  stopOthers(isAny?'any':'live');
  if(isAny){ renderAnywhere(); loadAnywhere().catch(quiet); }
  else { const v=VISA.info(T.to); $('#routeSub').textContent+=` · ${v.icon} ${v.label} (Turkish passport)`; renderCal(); renderRoute(); loadLive().catch(quiet); }
}

document.addEventListener('DOMContentLoaded',()=>{
  // a tab left open (phone, home-screen app) showed old fares as live: back after 10 minutes, the prices are asked again
  const again=()=>{ if(document.visibilityState==='hidden'||Date.now()-searchedAt<=10*60e3) return; searchAgain(); autoAgain=true; try{ render(); }finally{ autoAgain=false; } };
  document.addEventListener('visibilitychange',again); window.addEventListener('pageshow',e=>{ if(e.persisted) again(); });
  const qp=new URLSearchParams(location.search), patch={};
  Object.assign(patch,H.fixDates(H.urlPatch(qp),H.trip()));
  if(patch.to) patch.city=H.hotelCity(patch.to);
  if(/^(week|month)$/.test(qp.get('cal')||'')) cal.view=qp.get('cal');
  if(/^(rt|ow|mc|via|open|meet|legs|route)$/.test(qp.get('trip')||'')) patch.tripType=qp.get('trip');
  { const st=String(qp.get('stops')||'').toUpperCase().split(',').filter(c=>c==='ANY'||AP.byCode(c)).slice(0,5); if(st.length) patch.routeStops=st; }   // ?trip=route&stops=PMI,MLA,ANY
  { const bk=String(qp.get('back')||'').toUpperCase(); if(bk==='ANY'||AP.byCode(bk)) patch.routeEnd=bk; }
  if(qp.get('order')==='any') patch.routeAnyOrder=true;   // &order=any
  if(qp.has('nights')) patch.routeNights=qp.get('nights').split(',').slice(0,5).map(v=>{ const k=parseInt(v,10); return k>=1&&k<=30?k:null; });   // &nights=5,2,
  { const fin=String(qp.get('finish')||'').toUpperCase(); if(AP.byCode(fin)) patch.viaEnd=fin; }   // ?trip=open&finish=IST
  { const fr=String(qp.get('friend')||'').toUpperCase(); if(AP.byCode(fr)) patch.meetFrom=fr; }   // ?trip=meet&friend=BER
  if(qp.get('visa')) patch.visaSel=qp.get('visa').split(',').filter(k=>VISA.ALL.includes(k));
  if(Object.keys(patch).length) H.setTrip(patch);
  const f=$('#f'); T=H.trip(); flex=T.flex; tripType=T.tripType;
  /* put the current search into the form: on load, and when a tab brings back its own search */
  const put=(el,code)=>{ if(code) setAirport(el,code); else { el.value=''; el.dataset.code=''; el.dataset.label=''; } };
  function fillForm(){
    T=H.trip(); flex=T.flex;
    put(f.from,T.from); put(f.to,T.to);
    f.start.value=T.start; f.end.value=T.end; f.adults.value=T.adults; f.children.value=T.children; f.cabin.value=T.cabin;
    f.currency.value=T.currency; f.minNights.value=T.minNights||''; f.budget.value=T.budget||''; f.nearby.checked=!!T.nearby; f.direct.checked=!!T.direct;
    put($('#viaMid'),T.viaMid||'ANY'); put($('#viaLast'),T.viaLast); put($('#viaEnd'),T.viaEnd); put($('#meetFrom'),T.meetFrom);
    $('#mcStops').value=T.mcStops||1; $('#mcCities').value=T.mcCities||2; $('#mcMin').value=T.mcMin||3; $('#mcMax').value=T.mcMax||5; put($('#mcMust'),T.mcMust);
    renderLegRows(T.legs&&T.legs.length?T.legs:[{from:T.from!=='ANY'?T.from:''},{}]); $('#legGap').value=T.legGap==null?1:T.legGap;
    renderRouteRows(T.routeStops&&T.routeStops.length?T.routeStops:['ANY','ANY'],T.routeNights||[]); put($('#routeEnd'),T.routeEnd); $('#routeAnyOrder').checked=!!T.routeAnyOrder;
  }
  fillForm();
  /* what the form holds now, searched or not, so a tab switch keeps unsent edits too */
  const codeIf=el=>el.value.trim()?H.codeOf(el)||null:null, noAny=c=>c==='ANY'?null:c;
  /* a number field inside its limits (also written back to the field); def when it is empty */
  const num=(el,lo,hi,def)=>{ const v=Math.round(+el.value), n=el.value.trim()===''||!Number.isFinite(v)?def:Math.min(hi,Math.max(lo,v)); if(el.value.trim()!=='') el.value=n; return n; };
  /* the same on every tab */
  const shared=()=>({adults:num(f.adults,1,9,1),children:num(f.children,0,8,0),cabin:f.cabin.value,currency:f.currency.value});
  /* the settings in the multi-city results panel */
  const multiVals=()=>{ const mn=num($('#mcMin'),1,14,3), mx=num($('#mcMax'),mn,14,mn);
    return {mcStops:+$('#mcStops').value||1,mcCities:+$('#mcCities').value||2,mcMin:mn,mcMax:mx,mcMust:codeIf($('#mcMust'))}; };
  const formSnap=()=>({from:codeIf(f.from)||T.from,to:codeIf(f.to)||'ANY',start:f.start.value||T.start,end:f.end.value||T.end,flex,
    nearby:f.nearby.checked,direct:f.direct.checked,minNights:num(f.minNights,0,60,0),budget:Math.max(0,+f.budget.value||0),
    viaMid:noAny(codeIf($('#viaMid'))),viaLast:codeIf($('#viaLast')),viaEnd:codeIf($('#viaEnd')),meetFrom:noAny(codeIf($('#meetFrom'))),
    legs:readLegRows().filter(l=>l.from&&l.to).map(({from,to,day})=>({from,to,day})),legGap:(g=>Number.isFinite(g)?g:1)(parseInt($('#legGap').value,10)),
    routeStops:routeCodes().map(c=>c||'ANY'),routeEnd:codeIf($('#routeEnd')),routeNights:routeNightsNow(),routeAnyOrder:$('#routeAnyOrder').checked,...multiVals()});
  const pills=[...document.querySelectorAll('#flexPills button')], segs=[...document.querySelectorAll('#tripType button')];
  const paint=()=>{ pills.forEach(b=>b.classList.toggle('on',+b.dataset.v===flex)); segs.forEach(b=>b.classList.toggle('on',b.dataset.v===tripType));
    $('#endWrap').style.display=tripType==='ow'?'none':'';
    // multi-city starts and ends at home, so "To" and the swap button don't apply
    const mcOn=tripType==='mc', viaOn=isVia(tripType), openOn=tripType==='open', routeOn=tripType==='route', multiOn=isMulti(tripType);
    // multi-city, the via route and Build a route start at home: the route row below replaces "To"
    f.to.closest('label').style.display=multiOn?'none':''; $('#swap').style.display=multiOn?'none':'';
    document.querySelectorAll('.route-only').forEach(el=>el.style.display=routeOn?'':'none');
    document.querySelectorAll('.via-only').forEach(el=>el.style.display=viaOn?'':'none'); document.querySelectorAll('.open-only').forEach(el=>el.style.display=openOn?'':'none');
    $('#viaLastLbl').textContent=openOn?'Last stop':'Last stop, then home'; $('#mcMustLbl').parentNode.style.display=mcOn?'':'none';
    f.nearby.closest('label').style.display=multiOn?'none':'';
    f.budget.closest('label').style.display=multiOn?'none':'';   // the budget applies to Anywhere and country searches
    $('#mcStopsWrap').style.display=viaOn?'':'none'; $('#mcCitiesWrap').style.display=mcOn?'':'none';
    // meet-up: you + a friend's home city, "To" is where you meet (or Anywhere); each flies home
    const meetOn=tripType==='meet', toL=f.to.closest('label');
    document.querySelectorAll('.meet-only').forEach(el=>el.style.display=meetOn?'':'none');
    $('#fromLbl').textContent=meetOn?'You fly from':'From'; $('#toLbl').textContent=meetOn?'Meet in':'To';
    // my flights: the list of flights replaces From and To
    const legsOn=tripType==='legs';
    document.querySelectorAll('.legs-only').forEach(el=>el.style.display=legsOn?'':'none');
    $('#startLbl').textContent=legsOn?'First flight around':'Leave around'; $('#endLbl').textContent=legsOn?'Last flight around':'Come back around';
    if(legsOn){ f.from.closest('label').style.display='none'; toL.style.display='none'; $('#swap').style.display='none'; $('#endWrap').style.display='';
      f.nearby.closest('label').style.display='none'; f.budget.closest('label').style.display='none'; f.minNights.closest('label').style.display='none'; }
    else { f.from.closest('label').style.display=''; f.minNights.closest('label').style.display=''; }
    if(meetOn){ $('#swap').style.display='none'; $('#endWrap').style.display=''; f.nearby.closest('label').style.display='none'; f.budget.closest('label').style.display='none'; } };
  pills.forEach(b=>b.onclick=()=>{flex=+b.dataset.v;paint();submit();});
  // each tab keeps its own search: remember the one on screen, bring back the next tab's (or its defaults)
  segs.forEach(b=>b.onclick=()=>{ if(b.dataset.v===tripType) return;
    TABS.save(tripType,{...H.trip(),...formSnap()}); tripType=b.dataset.v; H.setTrip({...shared(),...TABS.patch(tripType),tripType});
    fillForm(); paint(); selected=null; $('#detail').classList.remove('show'); render(); });
  paint();
  $('#swap').onclick=()=>{ const a=H.codeOf(f.from), b=H.codeOf(f.to);
    setAirport(f.from,b); setAirport(f.to,a); submit(); };
  f.start.onchange=()=>{ if(f.end.value<=f.start.value) f.end.value=H.fmt(H.add(H.parse(f.start.value),7)); };
  /* force=true (the Search button): search again even when nothing changed, e.g. after a failed or stuck search */
  function submit(force){
    if(tripType==='legs'){
      // switching to the tab with no flight typed yet: show the empty state, no warning
      if(force!==true&&!readLegRows().some(l=>l.from&&l.to)){ H.setTrip({tripType,legs:[]}); render(); return; }
      const legs=readLegs(); if(!legs) return;
      if(!f.start.value||f.start.value<H.fmt(new Date())){ H.toast('Pick a first-flight date from today on'); f.start.focus(); return; }
      if(legs.length>1&&f.end.value<=f.start.value){ H.toast('The last flight must be after the first one'); f.end.focus(); return; }
      H.setTrip({legs,legGap:(g=>Number.isFinite(g)?Math.max(0,Math.min(14,g)):1)(parseInt($('#legGap').value,10)),start:f.start.value,end:f.end.value||f.start.value,flex,tripType,...shared(),direct:f.direct.checked});
      selected=null; $('#detail').classList.remove('show'); if(force===true) searchAgain(); render(); return;
    }
    const from=H.codeOf(f.from), to=H.codeOf(f.to);
    if(!from){ H.toast('Pick where you fly from, or choose 🌍 Anywhere'); f.from.focus(); return; }
    if(from==='ANY'&&(to==='ANY'||tripType==='mc')){ H.toast(tripType==='mc'?'Multi-city needs a home airport (e.g. NUE)':'Pick a city or country on at least one side'); f.from.focus(); return; }
    if((isVia(tripType)||tripType==='route')&&(from==='ANY'||H.isCountry(from))){ H.toast('Pick your home airport in From (e.g. NUE)'); f.from.focus(); return; }
    let meetPatch={};
    if(tripType==='meet'){
      const mf=$('#meetFrom').value.trim()?H.codeOf($('#meetFrom')):'';
      if(from==='ANY'||H.isCountry(from)){ H.toast('Pick your home airport in "You fly from" (e.g. NUE)'); f.from.focus(); return; }
      if(!mf||mf==='ANY'||H.isCountry(mf)){ H.toast("Pick your friend's home airport (e.g. Berlin)"); $('#meetFrom').focus(); return; }
      if(mf===from){ H.toast('Your friend flies from a different city than you'); $('#meetFrom').focus(); return; }
      if(to&&(to===from||to===mf)){ H.toast('Meet somewhere other than your two home cities'); f.to.focus(); return; }
      meetPatch={meetFrom:mf};
    }
    if(tripType==='mc'&&H.isCountry(from)){ H.toast('Multi-city needs a home airport (e.g. NUE), not a whole country'); f.from.focus(); return; }
    if(!to&&tripType!=='mc'&&tripType!=='meet'&&tripType!=='route'){ H.toast('Pick a destination, or choose 🌍 Anywhere'); f.to.focus(); return; }
    if((tripType==='rt'||tripType==='ow')&&from===to){ H.toast('From and To are the same: pick another destination'); f.to.focus(); return; }
    if(!f.start.value||f.start.value<H.fmt(new Date())){ H.toast('Pick a departure date from today on'); f.start.focus(); return; }
    if(tripType!=='ow'&&f.end.value<=f.start.value){ H.toast('Return must be after departure'); return; }
    let viaPatch={};
    if(tripType==='route'){ const r=readRoute(from); if(!r) return; viaPatch=r; }
    if(isVia(tripType)){
      const vm=$('#viaMid').value.trim()?H.codeOf($('#viaMid')):'ANY', vl=$('#viaLast').value.trim()?H.codeOf($('#viaLast')):'';
      if(!vl){ H.toast('Pick your last stop before home, e.g. Mallorca, or 🌍 Anywhere'); $('#viaLast').focus(); return; }
      if(vl===from){ H.toast('The last stop must be different from home'); $('#viaLast').focus(); return; }
      viaPatch={viaMid:vm&&vm!=='ANY'?vm:null,viaLast:vl};
      if(tripType==='open'){ const ve=endCode(); if(!ve) return; if(ve===vl&&ve!=='ANY'){ H.toast('B must be different from the last stop'); $('#viaEnd').focus(); return; } viaPatch.viaEnd=ve; }
    }
    H.setTrip({...viaPatch,...meetPatch,chosen:null,from,to:tripType==='meet'?(to||'ANY'):(to||T.to),city:H.hotelCity(to||T.to),start:f.start.value,end:f.end.value,flex,tripType,nearby:f.nearby.checked,
      ...shared(),...(isMulti(tripType)?multiVals():{}),minNights:num(f.minNights,0,60,0),budget:Math.max(0,+f.budget.value||0),direct:f.direct.checked});
    selected=null; $('#detail').classList.remove('show'); if(force===true) searchAgain(); render();
  }
  f.onsubmit=e=>{e.preventDefault();submit(true);};
  visaMultiSelect($('#visaMs'),()=>render());
  renderAlMs([]);                                   // the Airlines menu shows before the first search too
  f.direct.addEventListener('change',submit);
  // every airline is live everywhere (Kiwi.com answers the browser); only the Google Flights check of a date needs the server
  $('#srcNote').innerHTML='✈️ <b>Live prices only.</b> Ryanair for every day around your dates, and <b>every other airline</b> (Pegasus, Wizz Air, easyJet, SunExpress, Lufthansa…) live from <b>Kiwi.com</b>: one booking, at most one stop, no self-transfer.'+
    (liveServed()?' Open a date and Google Flights checks it too, for free.':' The live Google Flights check for a date works on the computer running <code>start.bat</code>.')+
    ' Always check the final price on the booking site.';
  document.querySelectorAll('#calView button').forEach(b=>b.onclick=()=>{ cal.view=b.dataset.v; H.save('calView',cal.view);
    cal.outMonth=T.start.slice(0,7); cal.backMonth=T.end.slice(0,7); renderCal(); });
  // multi-city controls
  $('#legAdd').onclick=()=>{ const cur=readLegRows(), last=cur[cur.length-1]; if(cur.length>=8){ H.toast('Up to 8 flights'); return; }
    renderLegRows([...cur,{from:last&&last.to||''}]); };   // no focus: the suggestions would cover this button
  $('#meetFrom').addEventListener('change',()=>{ if(tripType==='meet'&&$('#meetFrom').value.trim()) submit(); });
  ['#meetQ','#meetGap','#meetMax'].forEach(s=>$(s).addEventListener('input',()=>{ if(!meet.loading&&meet.res) renderMeetList(); }));
  $('#mcGo').onclick=()=>submit(true);               // Find routes: the same as Search
  $('#routeAdd').onclick=()=>{ const cur=routeCodes(); if(cur.length>=5){ H.toast('Up to 5 stops'); return; }
    renderRouteRows([...cur,'ANY'],routeNightsNow()); };   // the new stop is Anywhere; no focus, so its suggestions don't cover the button
  $('#routeAnyOrder').addEventListener('change',()=>{ if(tripType==='route') submit(); });   // ticking Any order searches again
  $('#mcStops').addEventListener('change',()=>$('#mcGo').click());
  $('#mcCities').addEventListener('change',()=>$('#mcGo').click());
  ['#viaMid','#viaLast','#viaEnd'].forEach(s=>$(s).addEventListener('change',()=>{ if(isVia(tripType)&&$('#viaLast').value.trim()&&(tripType!=='open'||$('#viaEnd').value.trim())) submit(); }));
  $('#mcSort').addEventListener('change',()=>{ if(!mc.loading&&mc.res) renderMcList(); });
  ['#mcQ','#mcMaxP'].forEach(s=>$(s).addEventListener('input',()=>{ if(!mc.loading&&mc.res) renderMcList(); }));
  ['#qDest','#qMax','#qSort'].forEach(s=>$(s).addEventListener('input',()=>{ if(!any.loading) renderDealList(); }));
  $('#clearFares').onclick=()=>{ if(!confirm('Remove all saved fares for this route?')) return;
    const F=fares(); for(const k in F) if(F[k].from===T.from&&F[k].to===T.to) delete F[k]; H.save('fares',F); renderRoute(); };
  render();
});
})();
