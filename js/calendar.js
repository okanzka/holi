/* ============ Heybe — calendar: public holidays (Bavaria + Türkiye) and your own plans ============
   Only full days off work. Half days (arife, 28 Oct afternoon) and Sundays-only feasts are left out. */
const HOL = {
  /* Easter Sunday (Gregorian, anonymous algorithm) */
  easter(y){
    const a=y%19, b=Math.floor(y/100), c=y%100, d=Math.floor(b/4), e=b%4, f=Math.floor((b+8)/25), g=Math.floor((b-f+1)/3),
      h=(19*a+b-d-g+15)%30, i=Math.floor(c/4), k=c%4, l=(32+2*e+2*i-h-k)%7, m=Math.floor((a+11*h+22*l)/451),
      month=Math.floor((h+l-7*m+114)/31), day=((h+l-7*m+114)%31)+1;
    return new Date(y,month-1,day);
  },
  /* Ramazan and Kurban Bayramı first days, from the Diyanet calendar. Add new years here when Diyanet publishes them. */
  EID:{
    2025:{ramazan:'2025-03-30',kurban:'2025-06-06'},
    2026:{ramazan:'2026-03-20',kurban:'2026-05-27'},
    2027:{ramazan:'2027-03-09',kurban:'2027-05-16'},
    2028:{ramazan:'2028-02-26',kurban:'2028-05-05'},
    2029:{ramazan:'2029-02-14',kurban:'2029-04-24'},
    2030:{ramazan:'2030-02-04',kurban:'2030-04-13'},
  },
  bavaria(y){
    const e=HOL.easter(y), at=n=>H.fmt(H.add(e,n)), d=(m,dd)=>`${y}-${String(m).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;
    return [
      [d(1,1),"New Year's Day",'Neujahr'],
      [d(1,6),'Epiphany','Heilige Drei Könige'],
      [at(-2),'Good Friday','Karfreitag'],
      [at(1),'Easter Monday','Ostermontag'],
      [d(5,1),'Labour Day','Tag der Arbeit'],
      [at(39),'Ascension Day','Christi Himmelfahrt'],
      [at(50),'Whit Monday','Pfingstmontag'],
      [at(60),'Corpus Christi','Fronleichnam'],
      [d(8,15),'Assumption Day','Mariä Himmelfahrt','Munich only, not Nürnberg'],
      [d(10,3),'German Unity Day','Tag der Deutschen Einheit'],
      [d(11,1),"All Saints' Day",'Allerheiligen'],
      [d(12,25),'Christmas Day','1. Weihnachtstag'],
      [d(12,26),'Boxing Day','2. Weihnachtstag'],
    ].map(([date,name,local,note])=>({date,name,local,note:note||'',country:'DE'}));
  },
  turkey(y){
    const d=(m,dd)=>`${y}-${String(m).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;
    const out=[
      [d(1,1),"New Year's Day",'Yılbaşı'],
      [d(4,23),"National Sovereignty and Children's Day",'Ulusal Egemenlik ve Çocuk Bayramı'],
      [d(5,1),'Labour Day','Emek ve Dayanışma Günü'],
      [d(5,19),'Youth and Sports Day','Atatürk’ü Anma, Gençlik ve Spor Bayramı'],
      [d(7,15),'Democracy and National Unity Day','Demokrasi ve Milli Birlik Günü'],
      [d(8,30),'Victory Day','Zafer Bayramı'],
      [d(10,29),'Republic Day','Cumhuriyet Bayramı'],
    ];
    const eid=HOL.EID[y];
    if(eid){
      for(let i=0;i<3;i++) out.push([H.fmt(H.add(H.parse(eid.ramazan),i)),`Eid al-Fitr, day ${i+1}`,`Ramazan Bayramı ${i+1}. gün`]);
      for(let i=0;i<4;i++) out.push([H.fmt(H.add(H.parse(eid.kurban),i)),`Eid al-Adha, day ${i+1}`,`Kurban Bayramı ${i+1}. gün`]);
    }
    return out.map(([date,name,local])=>({date,name,local,note:'',country:'TR'}));
  },
  /* days off you added yourself (plans marked off), as holidays */
  mine(y,plans){ return Object.entries(plans||{}).filter(([d])=>d.startsWith(y+'-'))
    .flatMap(([date,ps])=>(ps||[]).filter(p=>p.off).map(p=>({date,name:p.text,local:'',note:'',country:'MY',id:p.id}))); },
  /* every holiday of the year, by date (plus your own days off when plans are given) */
  year(y,plans){ return [...HOL.bavaria(y),...HOL.turkey(y),...HOL.mine(y,plans)].sort((a,b)=>a.date.localeCompare(b.date)||a.country.localeCompare(b.country)); },
  byDate(y,plans){ const m={}; HOL.year(y,plans).forEach(h=>(m[h.date]=m[h.date]||[]).push(h)); return m; },
  /* the same for every day from a to b (a month's grid can reach into the next year) */
  between(a,b,plans){ const m={}; for(let y=a.getFullYear();y<=b.getFullYear();y++) Object.assign(m,HOL.byDate(y,plans)); return m; },
  hasEid(y){ return !!HOL.EID[y]; },
};

/* your own plans: { 'YYYY-MM-DD': [{id,text,off}] } in localStorage; off = a day off you add yourself */
const PLANS = {
  all(){ const p=H.load('plans',{}); return p&&typeof p==='object'&&!Array.isArray(p)?p:{}; },
  on(date){ return PLANS.all()[date]||[]; },
  add(date,text,off){ text=String(text||'').trim().slice(0,200); if(!text) return null;
    const all=PLANS.all(), item={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),text};
    if(off) item.off=true;
    (all[date]=all[date]||[]).push(item); H.save('plans',all); return item; },
  remove(date,id){ const all=PLANS.all(); all[date]=(all[date]||[]).filter(p=>p.id!==id); if(!all[date].length) delete all[date]; H.save('plans',all); },
};

/* ---------- page ---------- */
function calendarPage(){
  const grid=document.getElementById('hcGrid'); if(!grid) return;
  const today=H.fmt(new Date());
  let view=new Date(); view.setDate(1); view.setHours(0,0,0,0);
  let sel=today;
  const show=H.load('calShow',{DE:true,TR:true});
  const tag=c=>`<span class="hc-tag ${c.toLowerCase()}">${c}</span>`;
  const visible=list=>(list||[]).filter(h=>show[h.country]!==false);   // your own days off (MY) always show

  function month(){
    const y=view.getFullYear(), m=view.getMonth(), plans=PLANS.all();
    document.getElementById('hcTitle').textContent=view.toLocaleDateString('en-GB',{month:'long',year:'numeric'});
    const start=H.add(view,-((view.getDay()+6)%7));   // Monday first
    const hol=HOL.between(start,H.add(start,41),plans);
    let html=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>`<div class="hc-dow">${d}</div>`).join('');
    for(let i=0;i<42;i++){
      const d=H.add(start,i), k=H.fmt(d), hs=visible(hol[k]), ps=(plans[k]||[]).filter(p=>!p.off);
      if(i>=35&&d.getMonth()!==m) break;
      const cls=['hc-day', d.getMonth()!==m?'out':'', k===today?'today':'', k===sel?'sel':'', hs.length?'hol':'', d.getDay()%6===0?'wkd':''].join(' ');
      html+=`<button type="button" class="${cls}" data-d="${k}" aria-label="${H.esc(H.nice(d)+(hs.length?', '+hs.map(h=>h.country+' '+h.name).join(', '):'')+(ps.length?`, ${ps.length} plan${ps.length>1?'s':''}`:''))}">
        <span class="n">${d.getDate()}</span>
        ${hs.length?`<span class="hc-tags">${[...new Set(hs.map(h=>h.country))].map(tag).join('')}</span>`:''}
        ${hs.map(h=>`<small class="hc-h">${H.esc(h.name)}</small>`).join('')}
        ${ps.map(p=>`<small class="hc-p">${H.esc(p.text)}</small>`).join('')}
      </button>`;
    }
    grid.innerHTML=html;
    const miss=[y,new Date(start.getTime()+41*864e5).getFullYear()].filter(yy=>!HOL.hasEid(yy));
    document.getElementById('hcEid').hidden=!(show.TR&&miss.length);
    document.getElementById('hcEid').textContent=`ℹ️ Ramazan and Kurban Bayramı dates for ${[...new Set(miss)].join(', ')} are not published by Diyanet yet, so they are not shown.`;
    day(); list();
  }

  function day(){
    const d=H.parse(sel), hs=visible(HOL.byDate(d.getFullYear(),PLANS.all())[sel]), ps=PLANS.on(sel).filter(p=>!p.off);
    document.getElementById('hcDayTitle').textContent=d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    document.getElementById('hcDayHol').innerHTML=hs.length?hs.map(h=>`<li>${tag(h.country)} <b>${H.esc(h.name)}</b> <span class="muted">${H.esc(h.local)}</span>${h.note?` <em class="hc-note">${H.esc(h.note)}</em>`:''}${h.id?`<button type="button" class="hc-x" data-id="${h.id}" aria-label="Delete day off">✕</button>`:''}</li>`).join(''):'<li class="muted">No public holiday.</li>';
    document.getElementById('hcPlans').innerHTML=ps.length?ps.map(p=>`<li><span>${H.esc(p.text)}</span><button type="button" class="hc-x" data-id="${p.id}" aria-label="Delete plan">✕</button></li>`).join(''):'<li class="muted">No plans yet.</li>';
  }

  function list(){
    const y=view.getFullYear(), hs=visible(HOL.year(y,PLANS.all()));
    document.getElementById('hcYear').textContent=y;
    document.getElementById('hcList').innerHTML=hs.length?hs.map(h=>{ const d=H.parse(h.date);
      return `<li class="${h.date<today?'past':''}"><button type="button" class="hc-go" data-d="${h.date}">${H.esc(H.nice(d))}</button><span>${tag(h.country)} ${H.esc(h.name)}${h.note?` <em class="hc-note">${H.esc(h.note)}</em>`:''}</span></li>`; }).join(''):'<li class="muted">Pick a country above.</li>';
  }

  function go(k){ sel=k; const d=H.parse(k); view=new Date(d.getFullYear(),d.getMonth(),1); month(); }

  document.getElementById('hcPrev').onclick=()=>{ view=new Date(view.getFullYear(),view.getMonth()-1,1); month(); };
  document.getElementById('hcNext').onclick=()=>{ view=new Date(view.getFullYear(),view.getMonth()+1,1); month(); };
  document.getElementById('hcToday').onclick=()=>go(today);
  grid.addEventListener('click',e=>{ const b=e.target.closest('.hc-day'); if(b) go(b.dataset.d); });
  document.getElementById('hcList').addEventListener('click',e=>{ const b=e.target.closest('.hc-go'); if(b){ go(b.dataset.d); document.getElementById('hcDay').scrollIntoView({behavior:'smooth',block:'nearest'}); } });
  ['hcPlans','hcDayHol'].forEach(id=>document.getElementById(id).addEventListener('click',e=>{ const b=e.target.closest('.hc-x'); if(b){ PLANS.remove(sel,b.dataset.id); month(); } }));
  document.getElementById('hcAdd').addEventListener('submit',e=>{ e.preventDefault(); const f=e.target.plan, off=e.target.off.checked;
    if(PLANS.add(sel,f.value,off)){ f.value=''; e.target.off.checked=false; month(); H.toast(off?'Day off added':'Plan added'); } });
  document.querySelectorAll('#hcShow .chip').forEach(c=>{ c.classList.toggle('on',!!show[c.dataset.c]); c.setAttribute('aria-pressed',!!show[c.dataset.c]);
    c.onclick=()=>{ show[c.dataset.c]=!show[c.dataset.c]; H.save('calShow',show); c.classList.toggle('on',show[c.dataset.c]); c.setAttribute('aria-pressed',show[c.dataset.c]); month(); }; });
  month();
}
document.addEventListener('DOMContentLoaded',calendarPage);
