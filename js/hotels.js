/* ============ Heybe — hotels page ============ */
(function(){
const $=s=>document.querySelector(s);
let S, selected=null;
const picked=new Set();   // shortlist ids ticked for "Book selected"

function initState(){
  const T=H.trip(), today=H.fmt(new Date()), ch=T.chosen&&T.chosen.ci>=today?T.chosen:null;   // a deal's dates that have passed are not searched
  // travellers or the currency changed on Flights: take them over (a Max / night typed in EUR means nothing in TRY)
  const sig=[T.city,T.start,T.end,ch&&ch.ci,ch&&ch.co,T.adults,T.children,T.rooms,T.currency].join('|');
  const saved=H.load('hotel',null);
  if(saved && saved.sig===sig && saved.ci>=today) return saved;
  const s={sig, city:T.city, ci:ch?ch.ci:T.start, co:ch?ch.co:T.end,
    flex:ch?0:Math.min(T.flex,2), adults:T.adults, children:T.children, rooms:T.rooms||1, budget:'', stars:[]};
  H.save('hotel',s); return s;
}
const save=()=>H.save('hotel',S);
const opts=(ci,co)=>({city:S.city,ci,co,adults:S.adults,children:S.children,rooms:S.rooms,stars:S.stars.join(',')});
/* the saved link, or a Booking.com search for this place with its own dates */
const bookUrl=h=>/^https?:\/\//i.test(h.link||'')?h.link:HOTEL_SITES[0].url({...opts(h.ci,h.co),city:[h.name,h.city].filter(Boolean).join(', '),stars:'',named:true});
const weekendNights=(ci,n)=>{ let w=0; for(let i=0;i<n;i++){ const d=H.add(ci,i).getDay(); if(d===5||d===6) w++; } return w; };
function tier(s){ return s<=45?'great':s<=52?'good':s<=60?'fair':'pricey'; }

function combos(){
  const a=H.parse(S.ci), b=H.parse(S.co), want=H.diff(a,b), out=[];
  const today=new Date(); today.setHours(0,0,0,0);
  for(let d=-S.flex; d<=S.flex; d++) for(let r=-S.flex; r<=S.flex; r++){
    const ci=H.add(a,d), co=H.add(b,r), n=H.diff(ci,co);
    if(ci<today||n<1) continue;
    const w=weekendNights(ci,n);
    out.push({ci,co,cis:H.fmt(ci),cos:H.fmt(co),n,w,d,r,score:40+25*(w/n)+2*(Math.abs(d)+Math.abs(r))+1.5*Math.abs(n-want)});
  }
  return out;
}

function render(){
  if(!(location.hash==='#stays'&&STAYS.plan())) $('#title').innerHTML=`Stays in <em>${H.esc(S.city||'…')}</em>`;
  $('#sub').textContent=`${H.nice(H.parse(S.ci))} – ${H.nice(H.parse(S.co))} · ${S.adults} adult${S.adults>1?'s':''}${S.children?' + '+S.children+(S.children>1?' children':' child'):''} · ${S.rooms} room${S.rooms>1?'s':''}`;
  const T=H.trip();
  if(T.chosen){ $('#sync').style.display=''; $('#sync').innerHTML=`🔗 Synced with your chosen flight: <b>${H.nice(H.parse(T.chosen.ci))} → ${H.nice(H.parse(T.chosen.co))}</b>. <a href="index.html">Change flight</a>`; }
  const C=combos(); renderMatrix(C); renderShortlist();
  if(selected){ const c=C.find(c=>c.cis===selected.cis&&c.cos===selected.cos); c?showDetail(c):$('#detail').classList.remove('show'); }
}

function renderMatrix(C){
  const m=$('#matrix');
  if(!C.length){ m.innerHTML='<tr><td class="na">No valid dates. Check-in must be in the future and before check-out.</td></tr>'; return; }
  const cis=[...new Set(C.map(c=>c.cis))].sort(), cos=[...new Set(C.map(c=>c.cos))].sort(), map={};
  C.forEach(c=>map[c.cis+'|'+c.cos]=c);
  const best=Math.min(...C.map(c=>c.score));
  m.innerHTML=`<tr><th class="corner">Check-in ↓ / out →</th>${cos.map(o=>`<th class="${o===S.co?'want':''}">${H.nice(H.parse(o))}</th>`).join('')}</tr>`+
    cis.map(i=>`<tr><th class="${i===S.ci?'want':''}" style="text-align:right">${H.nice(H.parse(i))}</th>${cos.map(o=>{
      const c=map[i+'|'+o]; if(!c) return '<td class="na">·</td>';
      const sel=selected&&selected.cis===c.cis&&selected.cos===c.cos?' sel':'';
      return `<td class="c-${tier(c.score)}${c.d===0&&c.r===0?' target':''}${sel}" data-k="${i}|${o}">${c.n} night${c.n>1?'s':''}<small>${c.w?c.w+' wknd':'no wknd'}${c.score===best?' · 👍':''}</small></td>`;
    }).join('')}</tr>`).join('');
  m.querySelectorAll('td[data-k]').forEach(td=>td.onclick=()=>{
    const [i,o]=td.dataset.k.split('|'); selected={cis:i,cos:o}; render(); $('#detail').scrollIntoView({behavior:'smooth'});
  });
}

function showDetail(c){
  const o=opts(c.cis,c.cos);
  $('#dTitle').textContent=`🏨 ${H.nice(c.ci)} → ${H.nice(c.co)}`;
  $('#dSub').textContent=`${S.city} · ${c.n} night${c.n>1?'s':''} (${c.w} weekend) · ${S.adults} adult${S.adults>1?'s':''}${S.children?', '+S.children+(S.children>1?' children':' child'):''} · ${S.rooms} room${S.rooms>1?'s':''}${S.stars.length?' · '+S.stars.join('/')+'★ on Booking':''}`;
  $('#dSites').innerHTML=siteButtons(HOTEL_SITES,o);
  const hf=$('#hf'); hf.site.innerHTML=HOTEL_SITES.map(s=>`<option>${s.name}</option>`).join('')+'<option>Hotel website</option><option>Other</option>';
  $('#openAll').onclick=()=>openAll(HOTEL_SITES,o);
  hf.onsubmit=e=>{ e.preventDefault();
    const L=H.list('shortlist');
    L.push({id:Date.now(),city:S.city,name:hf.name.value.trim(),site:hf.site.value,price:+hf.price.value,rating:hf.rating.value?+hf.rating.value:null,
      area:hf.area.value.trim(),link:hf.link.value.trim(),ci:c.cis,co:c.cos,nights:c.n,cur:H.trip().currency});
    H.save('shortlist',L); hf.reset(); H.toast('Added to shortlist 💖'); renderShortlist();
  };
  $('#detail').classList.add('show');
}

/* live places for the exact dates, from the same hotel search the stay planner uses */
const live={key:'',list:null,country:null,loading:false,error:''};
const fresh=()=>live.loading||(live.list||live.country)&&Date.now()-(live.at||0)<3600e3;   // an open tab does not show hours-old prices
async function liveSearch(){
  if(!S.city||S.co<=S.ci){ live.key=''; renderLive(); return; }
  if(S.ci<H.fmt(new Date())){ Object.assign(live,{key:'past',list:null,country:null,loading:false,error:'These dates have passed: pick new ones above'}); renderLive(); return; }
  const key=[S.city.toLowerCase(),S.ci,S.co,S.adults].join('|'); if(key===live.key&&fresh()) return renderLive();
  Object.assign(live,{key,list:null,country:null,loading:true,error:''}); renderLive();
  let list=null, country=null, error='';
  try{ if(!(await STAYS.available())) throw new Error('Hotel search needs the local server (start.bat)');
    const adults=Math.min(9,S.adults||1), cur=H.trip().currency;
    // a country name: its cities, cheapest typical night first (an older server without this answers with no country)
    try{ const r=await NET.json('/hotels/country?'+new URLSearchParams({q:S.city,ci:S.ci,co:S.co,adults,currency:cur}),{},180000), j=r.data||{};
      if(r.ok&&j.country) country=j; }catch(e){}
    if(!country) list=await STAYS.search({city:S.city,ci:S.ci,co:S.co},adults,cur); }
  catch(e){ error=e.message||'Hotel search failed'; }
  if(live.key!==key) return;                                            // a newer search started meanwhile
  Object.assign(live,{list,country,error,loading:false,at:list&&list.at||(country&&+country.at)||Date.now()}); renderLive();
}
// a tab left open (phone, home-screen app): back after the prices are an hour old, they are asked again
const again=()=>{ if(document.visibilityState!=='hidden'&&live.key&&(live.list||live.country)&&!fresh()) liveSearch(); };
document.addEventListener('visibilitychange',again); window.addEventListener('pageshow',e=>{ if(e.persisted) again(); });
function renderLive(){
  const box=$('#live'), n=H.diff(H.parse(S.ci),H.parse(S.co)), cur=H.trip().currency;
  $('#liveMap').classList.add('hidden'); STAYS.mapGone($('#liveMap'));   // shown again below, only for a list of places
  if(!live.key){ box.innerHTML=''; return; }
  // the sources price adults in one room (at most 9): Book shows the price for the rooms and children asked
  const a=Math.min(9,S.adults||1), room=S.children>0||S.rooms>1||S.adults>9?` · prices for ${a} adult${a>1?'s':''} in one room, Book shows yours`:'';
  const when=!live.loading&&live.at?` · prices checked ${new Date(live.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`:'';
  $('#liveSub').textContent=`${S.city} · ${H.nice(H.parse(S.ci))} – ${H.nice(H.parse(S.co))} (${n} night${n>1?'s':''})${S.budget?` · up to ${H.money(+S.budget,cur)} / night`:''}${room}${when}`;
  if(live.loading){ box.innerHTML='<div class="loading">Checking hotels and hostels… this can take up to a minute.</div>'; return; }
  if(live.error){ box.innerHTML=`<div class="empty">${H.esc(live.error)}. Use the sites in "Stay options" below instead.</div>`; return; }
  if(live.country) return renderCountry(box,n,cur);
  const L=STAYS.live(live.list,n,S.budget);
  if(!L.length){ box.innerHTML=`<div class="empty">No places found for ${H.esc(S.city)} on these dates${S.budget?' within your budget':''}. Try another spelling, other dates, or the sites below.</div>`; return; }
  box.innerHTML=L.map((p,i)=>{ const b=STAYS.book(p,opts(S.ci,S.co)), k=(p.photos||[]).length;
    return `<div class="item has-photo" data-card="${i}">
      <button type="button" class="pl-photo" data-open="${i}" aria-label="Photos and details: ${H.esc(p.name)}"><span aria-hidden="true">${p.hostel?'🛏️':'🏨'}</span>${p.image?`<img src="${H.esc(STAYS.photo(p.image))}" alt="" loading="lazy" decoding="async">`:''}${k>1?`<small>📷 ${k}</small>`:''}</button>
      <div>
      <div class="t"><button type="button" class="pl-name" data-open="${i}">${H.esc(p.name)}</button>${p.rating?`<span class="stay-pill">⭐ ${p.rating}</span>`:''}</div>
      <div class="s">${H.esc(p.type||'Hotel')}${p.source?' · cheapest on '+H.esc(p.source):''}</div></div>
      <div class="row">${p.noPrice?'<div class="hint">no price for these dates</div>':`<div><div class="amt">${H.money(p.tot/n,cur)}<span class="hint"> /night</span></div><div class="hint">${H.money(p.tot,cur)} total</div></div>`}
      ${p.noPrice?'':`<button class="btn ghost sm" data-live="${i}" title="Save to your shortlist" aria-label="Save ${H.esc(p.name)} to your shortlist">♡</button>`}
      <a class="btn primary sm" href="${H.esc(b.url)}" target="_blank" rel="noopener" title="Opens ${H.esc(b.site)} for this place with your dates">${H.esc(b.label)} ↗</a></div></div>`; }).join('');
  const save=b=>{ const p=L[+b.dataset.live], bk=STAYS.book(p,opts(S.ci,S.co));
    const SL=H.list('shortlist');
    SL.push({id:Date.now(),city:S.city,name:p.name,site:p.source||'Live price',price:Math.round(p.tot),rating:p.rating?Math.min(10,+(p.rating*2).toFixed(1)):null,
      area:'',link:bk.keep||bk.url,ci:S.ci,co:S.co,nights:n,cur});
    H.save('shortlist',SL); H.toast('Added to shortlist 💖'); renderShortlist(); b.disabled=true; b.textContent='♥'; };
  box.querySelectorAll('[data-live]').forEach(b=>b.onclick=()=>save(b));
  // the photo or the name opens the place window: all photos and details
  box.querySelectorAll('.pl-photo img').forEach(img=>img.onerror=()=>img.remove());
  box.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{ const i=+b.dataset.open, p=L[i], sv=box.querySelector(`[data-live="${i}"]`);
    STAYS.open(p,{nights:n,cur,book:STAYS.book(p,opts(S.ci,S.co)),action:sv&&!sv.disabled?{label:'♡ Save to shortlist',run:()=>save(sv)}:null}); });
  // the same places on a map, around the city centre (or their middle when the centre is unknown)
  const key=live.key;
  STAYS.centre(S.city).then(ctr=>{ if(live.key!==key) return;
    drawStayMap($('#liveMap'),box,L,{nights:n},{cur},ctr||STAYS.mid(L),!!ctr); });
}

/* a country was typed: its cities side by side, so the cheapest one can be picked and searched */
function renderCountry(box,n,cur){
  const C=live.country.cities;
  $('#liveSub').textContent=`Cities in ${live.country.country}, cheapest typical hotel night first · ${H.nice(H.parse(S.ci))} – ${H.nice(H.parse(S.co))} (${n} night${n>1?'s':''})${live.at?` · prices checked ${new Date(live.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`:''}`;
  box.innerHTML=C.map((c,i)=>{ const over=S.budget&&c.cheapest>+S.budget;
    return `<div class="item${i===0&&c.typical!=null?' best':''}"><div>
      <div class="t">${i===0&&c.typical!=null?'🏆 ':'📍 '}${H.esc(c.city)}${over?'<span class="stay-pill" style="background:var(--r-bg);color:var(--r-fg)">over budget</span>':''}</div>
      <div class="s">${c.priced?`${c.priced} place${c.priced>1?'s':''} checked`:'no prices for these dates'}</div></div>
      <div class="row">${c.typical==null?'':`<div><div class="amt">${H.money(c.typical,cur)}<span class="hint"> /night, typical hotel</span></div><div class="hint">from ${H.money(c.cheapest,cur)}</div></div>`}
      <button class="btn primary sm" data-city="${H.esc(c.city)}" aria-label="See stays in ${H.esc(c.city)}">See stays</button></div></div>`; }).join('');
  box.querySelectorAll('[data-city]').forEach(b=>b.onclick=()=>{ S.city=b.dataset.city; $('#f').city.value=S.city; save(); selected=null; render(); liveSearch();
    $('#live').scrollIntoView({behavior:'smooth',block:'nearest'}); });
}

function renderShortlist(){
  const by=$('#sortBy').value;
  const L=H.list('shortlist').filter(h=>h.city.toLowerCase()===String(S.city).toLowerCase());
  L.forEach(h=>{ h.pn=h.price/h.nights; h.val=h.rating?h.rating/h.pn:0; });
  // a saved price is the price of that day: say how old it is (the id is the time it was saved)
  const today=new Date().setHours(0,0,0,0), ago=h=>{ const t=h.at||(+h.id>1e12?+h.id:0); if(!t) return '';
    const d=Math.round((today-new Date(t).setHours(0,0,0,0))/864e5); return d<=0?'saved today':d===1?'saved yesterday':`saved ${d} days ago`; };
  L.sort(by==='price'?(a,b)=>a.pn-b.pn:by==='rating'?(a,b)=>(b.rating||0)-(a.rating||0):(a,b)=>b.val-a.val);
  $('#slSub').textContent=L.length?`${L.length} place${L.length>1?'s':''} in ${S.city}.${S.budget?` Budget: ${H.money(+S.budget)} / night.`:''}`:'';
  $('#bookAll').classList.toggle('hidden',!L.length); $('#bookSel').classList.toggle('hidden',!L.length);
  const ids=new Set(L.map(h=>String(h.id))); [...picked].forEach(id=>{ if(!ids.has(id)) picked.delete(id); });
  const paintSel=()=>{ const b=$('#bookSel'); b.disabled=!picked.size; b.textContent=picked.size?`Book selected (${picked.size}) ↗`:'Book selected'; }; paintSel();
  if(!L.length){ $('#shortlist').innerHTML=`<div class="empty">Nothing saved${S.city?' for '+H.esc(S.city):''} yet. Pick dates above, browse the sites, and save your favourites. 🌺</div>`; return; }
  $('#shortlist').innerHTML=L.map((h,i)=>{
    const over=S.budget&&(h.cur||H.trip().currency)===H.trip().currency&&h.pn>+S.budget;          // the budget is in the trip's currency: no rates to compare others
    const past=!!h.ci&&H.parse(h.ci)<today, when=ago(h);
    const safeLink=/^https?:\/\//i.test(h.link)?h.link:'';
    return `<div class="item${i===0?' best':''}"><div>
      <div class="t"><input type="checkbox" data-pick="${h.id}"${picked.has(String(h.id))?' checked':''} aria-label="Select ${H.esc(h.name)} for booking" style="width:auto;padding:0;box-shadow:none;margin:0 8px 0 0;vertical-align:-2px">${i===0?'🏆 ':''}${H.esc(h.name)}${h.rating?`<span class="stay-pill">⭐ ${h.rating}</span>`:''}${over?'<span class="stay-pill" style="background:var(--r-bg);color:var(--r-fg)">over budget</span>':''}</div>
      <div class="s">${H.esc(h.site)}${h.area?' · '+H.esc(h.area):''} · ${H.short(H.parse(h.ci))} → ${H.short(H.parse(h.co))} (${H.count(h.nights,'night')})${past?' · <b>dates passed</b>':''}</div></div>
      <div class="row"><div><div class="amt">${H.money(h.pn,h.cur)}<span class="hint"> /night</span></div><div class="hint">${H.money(h.price,h.cur)} total${when?' · '+when:''}</div></div>
      <a class="btn primary sm" href="${H.esc(bookUrl(h))}" target="_blank" rel="noopener" title="${safeLink?'Open your saved link':'Search this place on Booking.com with your dates'}">Book ↗</a>
      <button class="x" data-del="${h.id}" title="Remove">✕</button></div></div>`;
  }).join('');
  $('#shortlist').querySelectorAll('[data-pick]').forEach(c=>c.onchange=()=>{ c.checked?picked.add(c.dataset.pick):picked.delete(c.dataset.pick); paintSel(); });
  const book=list=>{ const n=H.openLinks(list.map(bookUrl));
    H.toast(n?`Your browser blocked ${n} tab${n>1?'s':''}. Allow pop-ups for this page and try again`:`Opened ${list.length} booking page${list.length>1?'s':''} ✓`); };
  $('#bookAll').onclick=()=>book(L);
  $('#bookSel').onclick=()=>book(L.filter(h=>picked.has(String(h.id))));
  $('#shortlist').querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{
    H.save('shortlist',H.list('shortlist').filter(h=>String(h.id)!==b.dataset.del)); renderShortlist(); });
}

document.addEventListener('DOMContentLoaded',()=>{
  S=initState(); const f=$('#f');
  f.city.value=S.city; f.ci.value=S.ci; f.co.value=S.co; f.adults.value=S.adults; f.children.value=S.children; f.rooms.value=S.rooms; f.budget.value=S.budget;
  const pills=[...document.querySelectorAll('#flexPills button')], stars=[...document.querySelectorAll('#stars button')];
  const paint=()=>{ pills.forEach(b=>b.classList.toggle('on',+b.dataset.v===S.flex)); stars.forEach(b=>b.classList.toggle('on',S.stars.includes(b.dataset.v))); };
  pills.forEach(b=>b.onclick=()=>{S.flex=+b.dataset.v;paint();save();render();});
  stars.forEach(b=>b.onclick=()=>{ const v=b.dataset.v; S.stars=S.stars.includes(v)?S.stars.filter(x=>x!==v):[...S.stars,v].sort(); paint(); save(); render(); });
  paint();
  f.ci.onchange=()=>{ if(f.co.value<=f.ci.value) f.co.value=H.fmt(H.add(H.parse(f.ci.value),3)); };
  f.onsubmit=e=>{ e.preventDefault();
    if(f.ci.value<H.fmt(new Date())){ H.toast('Pick a check-in date from today on'); f.ci.focus(); return; }
    if(f.co.value<=f.ci.value){ H.toast('Check-out must be after check-in'); return; }
    Object.assign(S,{city:f.city.value.trim(),ci:f.ci.value,co:f.co.value,adults:+f.adults.value||1,children:+f.children.value||0,rooms:+f.rooms.value||1,budget:f.budget.value});
    save(); selected=null; render(); liveSearch(); };
  $('#sortBy').onchange=renderShortlist;
  render();
  if(!(location.hash==='#stays'&&STAYS.plan())) liveSearch();   // opened for the stay planner: it searches its own cities (one search each, not one more)
});
})();
