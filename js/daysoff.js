/* ============ Heybe — days off: the public holidays of any country (and state, where they differ there), joined with
   the weekends into long breaks for the fewest leave days ============
   Holidays: Nager.Date (free, no key, 200+ countries), only the days off for everyone (type Public). Türkiye: the Diyanet
   dates of calendar.js (HOL.turkey), not Nager's guesses. Each country and year is saved for 30 days. */
const HOLS = {
  API:'https://date.nager.at/api/v3',
  TTL:30*864e5,
  /* states and regions by their ISO 3166-2 code (Nager gives the codes only) */
  REGIONS:{
    DE:{BB:'Brandenburg',BE:'Berlin',BW:'Baden-Württemberg',BY:'Bavaria',HB:'Bremen',HE:'Hesse',HH:'Hamburg',MV:'Mecklenburg-Vorpommern',NI:'Lower Saxony',
      NW:'North Rhine-Westphalia',RP:'Rhineland-Palatinate',SH:'Schleswig-Holstein',SL:'Saarland',SN:'Saxony',ST:'Saxony-Anhalt',TH:'Thuringia'},
    AT:{1:'Burgenland',2:'Carinthia',3:'Lower Austria',4:'Upper Austria',5:'Salzburg',6:'Styria',7:'Tyrol',8:'Vorarlberg',9:'Vienna'},
    CH:{AG:'Aargau',AI:'Appenzell Innerrhoden',AR:'Appenzell Ausserrhoden',BE:'Bern',BL:'Basel-Landschaft',BS:'Basel-Stadt',FR:'Fribourg',GE:'Geneva',GL:'Glarus',
      GR:'Graubünden',JU:'Jura',LU:'Lucerne',NE:'Neuchâtel',NW:'Nidwalden',OW:'Obwalden',SG:'St. Gallen',SH:'Schaffhausen',SO:'Solothurn',SZ:'Schwyz',TG:'Thurgau',
      TI:'Ticino',UR:'Uri',VD:'Vaud',VS:'Valais',ZG:'Zug',ZH:'Zurich'},
    ES:{AN:'Andalusia',AR:'Aragon',AS:'Asturias',CB:'Cantabria',CE:'Ceuta',CL:'Castile and León',CM:'Castilla-La Mancha',CN:'Canary Islands',CT:'Catalonia',
      EX:'Extremadura',GA:'Galicia',IB:'Balearic Islands',MC:'Murcia',MD:'Madrid',ML:'Melilla',NC:'Navarre',PV:'Basque Country',RI:'La Rioja',VC:'Valencian Community'},
    GB:{ENG:'England',NIR:'Northern Ireland',SCT:'Scotland',WLS:'Wales'},
    US:{AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',
      GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',
      MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',
      NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',
      SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'},
    CA:{AB:'Alberta',BC:'British Columbia',MB:'Manitoba',NB:'New Brunswick',NL:'Newfoundland and Labrador',NS:'Nova Scotia',NT:'Northwest Territories',
      NU:'Nunavut',ON:'Ontario',PE:'Prince Edward Island',QC:'Quebec',SK:'Saskatchewan',YT:'Yukon'},
    AU:{ACT:'Australian Capital Territory',NSW:'New South Wales',NT:'Northern Territory',QLD:'Queensland',SA:'South Australia',TAS:'Tasmania',VIC:'Victoria',WA:'Western Australia'},
    NZ:{AUK:'Auckland',BOP:'Bay of Plenty',CAN:'Canterbury',CIT:'Chatham Islands',GIS:'Gisborne',HKB:"Hawke's Bay",MBH:'Marlborough',MWT:'Manawatū-Whanganui',
      NSN:'Nelson',NTL:'Northland',OTA:'Otago',STL:'Southland',TKI:'Taranaki',WGN:'Wellington',WKO:'Waikato',WTC:'West Coast'},
    BA:{BIH:'Federation of Bosnia and Herzegovina',SRP:'Republika Srpska',BRC:'Brčko'},
    BR:{SP:'São Paulo'}, IT:{32:'Trentino-South Tyrol'}, PT:{20:'Azores',30:'Madeira'}, CL:{AP:'Arica y Parinacota',NB:'Ñuble'}, SV:{SS:'San Salvador'},
    BQ:{BO:'Bonaire',SA:'Saba',SE:'Sint Eustatius'}, SH:{AC:'Ascension',HL:'Saint Helena',TA:'Tristan da Cunha'}, FM:{KSA:'Kosrae',PNI:'Pohnpei',TRK:'Chuuk',YAP:'Yap'},
  },
  /* every region of these countries is in the list above: no "elsewhere", and a day off in all of them is a national one */
  FULL:new Set(['DE','AT','CH','ES','GB','US','CA','AU','NZ','BA','BQ','SH','FM']),
  /* Friday–Saturday weekends (everywhere else: Saturday–Sunday) */
  FRISAT:new Set(['BH','DZ','EG','IQ','LY','SD','SY','YE']),
  /* what the user starts with in a country with states: where Heybe's own people live */
  HOME:{DE:'BY',GB:'ENG'},
  weekend(cc){ return this.FRISAT.has(cc)?[5,6]:[6,0]; },
  regionName(cc,code){ const k=String(code).replace(/^[A-Z]{2}-/,''), t=this.REGIONS[cc]; return t&&t[k]||k; },
  countryName(cc,fallback){ if(cc==='TR') return 'Türkiye'; try{ return new Intl.DisplayNames(['en'],{type:'region'}).of(cc)||fallback||cc; }catch(e){ return fallback||cc; } },

  /* the countries Nager knows (saved for 30 days), Türkiye always; offline and never asked: Germany and Türkiye */
  async countries(signal){
    const c=H.load('holCountries',null), fresh=c&&Array.isArray(c.list)&&c.list.length&&Date.now()-c.t<this.TTL;
    if(fresh) return c.list;
    try{
      const r=await fetch(this.API+'/AvailableCountries',{signal}); if(!r.ok) throw new Error('HTTP '+r.status);
      const L=(await r.json()).filter(x=>/^[A-Z]{2}$/.test(x&&x.countryCode||'')).map(x=>({cc:x.countryCode,name:this.countryName(x.countryCode,x.name)}));
      if(!L.some(x=>x.cc==='TR')) L.push({cc:'TR',name:'Türkiye'});
      L.sort((a,b)=>a.name.localeCompare(b.name,'en'));
      H.save('holCountries',{t:Date.now(),list:L}); return L;
    }catch(e){ if(e&&e.name==='AbortError') throw e; return c&&Array.isArray(c.list)&&c.list.length?c.list:[{cc:'DE',name:'Germany'},{cc:'TR',name:'Türkiye'}]; }
  },
  /* one year's days off for everyone: [{date,name,local,regions}] (regions: null = the whole country, else ['DE-BY', …]) */
  async year(cc,y,signal){
    if(cc==='TR') return HOL.turkey(y).map(h=>({date:h.date,name:h.name,local:h.local,regions:null}));
    const key=`hol.${cc}.${y}`, c=H.load(key,null);
    if(c&&Array.isArray(c.list)&&Date.now()-c.t<this.TTL) return c.list;
    try{
      const r=await fetch(`${this.API}/PublicHolidays/${y}/${cc}`,{signal});
      if(!r.ok) throw new Error('HTTP '+r.status);
      const txt=await r.text(), raw=txt?JSON.parse(txt):[];
      const all=this.FULL.has(cc)&&this.REGIONS[cc]?Object.keys(this.REGIONS[cc]).length:Infinity;
      const list=(Array.isArray(raw)?raw:[]).filter(x=>x&&/^\d{4}-\d\d-\d\d$/.test(x.date)&&(x.types||[]).includes('Public')).map(x=>{
        const rg=Array.isArray(x.counties)&&x.counties.length?x.counties.filter(s=>typeof s==='string'):null;
        return {date:x.date,name:String(x.name||x.localName||''),local:x.localName&&x.localName!==x.name?String(x.localName):'',regions:rg&&rg.length<all?rg:null}; });
      H.save(key,{t:Date.now(),list}); return list;
    }catch(e){ if(e&&e.name==='AbortError') throw e; if(c&&Array.isArray(c.list)) return c.list; throw e; }
  },
  /* days off Nager leaves out, for some towns only: listed, but counted only when ticked */
  extras(cc,region,y){
    if(cc==='DE'&&region==='BY') return [
      {date:`${y}-08-08`,name:'Augsburg Peace Festival',local:'Augsburger Hohes Friedensfest',note:'Augsburg only',optional:true,regions:null},
      {date:`${y}-08-15`,name:'Assumption Day',local:'Mariä Himmelfahrt',note:'Catholic towns such as Munich, not Nürnberg',optional:true,regions:null}];
    return [];
  },
  /* the days off of one region ('' = the whole country's only) */
  forRegion(list,cc,region){ return list.filter(h=>!h.regions||(!!region&&h.regions.includes(cc+'-'+region))); },
  /* the regions to pick from: those with days off of their own, every state where the list is complete */
  regions(list,cc){
    const s=new Set(); list.forEach(h=>(h.regions||[]).forEach(r=>{ if(r.startsWith(cc+'-')) s.add(r.slice(cc.length+1)); }));
    if(!s.size) return [];
    if(this.FULL.has(cc)&&this.REGIONS[cc]) Object.keys(this.REGIONS[cc]).forEach(k=>s.add(k));
    return [...s].map(k=>({code:k,name:this.regionName(cc,k)})).sort((a,b)=>a.name.localeCompare(b.name,'en'));
  },
};

/* ---------- long breaks: the weekend and the holidays in a row, joined by as few leave days as possible ---------- */
const BRIDGE = {
  /* hols: [{date,name}] counted as days off; from, to: the days a break may start (YYYY-MM-DD); weekend: weekday numbers
     (0 = Sunday); own: your own days off (dates). before, after: leave days added at each end; a free day next to the new
     end comes along (a break may then start before from, never before today). Returns one entry per holiday (or holidays near enough to join), each with its options: for every
     number of leave days up to maxLeave the longest break, only when longer than with fewer leave days */
  plans({hols=[],from,to,weekend=[6,0],maxLeave=4,own=[],before=0,after=0,today=from}){
    const byDay=new Map(); hols.forEach(h=>{ if(!byDay.has(h.date)) byDay.set(h.date,[]); byDay.get(h.date).push(h); });
    const ownSet=new Set(own), wk=d=>weekend.includes(d.getDay());
    const free=d=>wk(d)||byDay.has(H.fmt(d))||ownSet.has(H.fmt(d));
    const pad=maxLeave+before+after+20;
    const a=H.add(H.parse(from),-pad), b=H.add(H.parse(to),pad);
    // runs of free days; a run with a holiday on a working day can start a break
    const runs=[]; let cur=null;
    for(let d=a; d<=b; d=H.add(d,1)){ const k=H.fmt(d);
      if(free(d)){ if(!cur) runs.push(cur={s:k,e:k,hol:[]}); cur.e=k; if(!wk(d)&&byDay.has(k)) cur.hol.push(...byDay.get(k)); }
      else cur=null; }
    const gap=i=>H.diff(H.parse(runs[i].e),H.parse(runs[i+1].s))-1;      // working days between run i and the next
    // holidays near enough to join with the leave days allowed make one entry (Christmas and New Year)
    const groups=[];
    runs.forEach((r,i)=>{ if(!r.hol.length) return; const g=groups[groups.length-1];
      let L=0; if(g) for(let k=g[g.length-1];k<i;k++) L+=gap(k);
      if(g&&L<=maxLeave) g.push(i); else groups.push([i]); });
    const workIn=(s,e)=>{ const L=[]; for(let d=H.parse(s); H.fmt(d)<=e; d=H.add(d,1)) if(!free(d)) L.push(H.fmt(d)); return L; };
    const out=[];
    groups.forEach(g=>{
      const lo=g[0], hi=g[g.length-1], W=[];
      let reach=0;
      for(let i=hi;i>=0;i--){
        if(i<lo){ reach+=gap(i); if(reach>maxLeave) break; }
        let L=0;
        for(let j=i;j<runs.length;j++){
          if(j>i){ L+=gap(j-1); if(L>maxLeave) break; }
          if(g.some(m=>m>=i&&m<=j)) W.push({s:runs[i].s,e:runs[j].e,leave:L,days:H.diff(H.parse(runs[i].s),H.parse(runs[j].e))+1});
        }
      }
      const ok=W.filter(w=>w.s>=from&&w.s<=to&&(w.leave>0||w.days>=3));
      const opts=[];
      for(let L=0;L<=maxLeave;L++){
        const c=ok.filter(w=>w.leave===L); if(!c.length) continue;
        const m=Math.max(...c.map(w=>w.days)); if(opts.length&&m<=opts[opts.length-1].days) continue;
        c.filter(w=>w.days===m).sort((x,y)=>x.s<y.s?-1:x.s>y.s?1:0).slice(0,2).forEach((w,k)=>opts.push({...w,alt:k>0}));
      }
      if(!opts.length) return;
      // the leave days added at each end, then the free days next to the new ends
      const ext=opts.map(o=>{
        let s=H.add(H.parse(o.s),-before), e=H.add(H.parse(o.e),after);
        while(free(H.add(s,-1))) s=H.add(s,-1);
        while(free(H.add(e,1))) e=H.add(e,1);
        const S=H.fmt(s), E=H.fmt(e), leaveDays=workIn(S,E);
        return {s:S,e:E,days:H.diff(s,e)+1,leave:leaveDays.length,leaveDays,alt:o.alt,eve:H.fmt(H.add(s,-1))};
      }).filter((o,i,A)=>o.s>=today&&A.findIndex(x=>x.s===o.s&&x.e===o.e)===i);
      if(!ext.length) return;
      // the best value: the most days off for each leave day (more days when even)
      let best=-1; ext.forEach((o,i)=>{ if(!o.leave) return; const b0=best<0?null:ext[best];
        if(!b0||o.days/o.leave>b0.days/b0.leave||(o.days/o.leave===b0.days/b0.leave&&o.days>b0.days)) best=i; });
      // the holidays the breaks hold (Christmas is gone once only New Year's breaks are left)
      const hs=g.flatMap(i=>runs[i].hol).filter(h=>ext.some(o=>h.date>=o.s&&h.date<=o.e)), seen=new Set();
      out.push({date:hs[0].date,hols:hs.filter(h=>{ const k=h.date+h.name; if(seen.has(k)) return false; seen.add(k); return true; }),options:ext,best});
    });
    return out;
  },
};

/* ---------- page ---------- */
function daysOffPage(){
  const list=document.getElementById('doList'); if(!list) return;
  const $=id=>document.getElementById(id);
  const today=H.fmt(new Date());
  const st=Object.assign({cc:'DE',region:{},period:'12',weekend:'',maxLeave:4,before:0,after:0,evening:true,sort:'date',pick:{}},H.load('daysOff',{}));
  if(!st.region||typeof st.region!=='object') st.region={};
  if(!st.pick||typeof st.pick!=='object') st.pick={};
  const save=()=>H.save('daysOff',st);
  let raw=[], loading=null, err='';
  const DOW=['Su','Mo','Tu','We','Th','Fr','Sa'];
  const nice=s=>H.parse(s).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
  const niceTr=s=>H.parse(s).toLocaleDateString('tr-TR',{weekday:'long',day:'numeric',month:'long'});
  const region=()=>st.region[st.cc]!=null?st.region[st.cc]:(HOLS.HOME[st.cc]||'');
  const weekend=()=>st.weekend?st.weekend.split(',').map(Number):HOLS.weekend(st.cc);
  const span=()=>{ if(st.period==='12') return [today,H.fmt(H.add(H.add(H.parse(today),365),-1))];
    const y=+st.period; return [`${y}-01-01`>today?`${y}-01-01`:today,`${y}-12-31`]; };
  const years=()=>{ const [f,t]=span(), y0=+f.slice(0,4)-(f.slice(5)<'02'?1:0), y1=+t.slice(0,4)+(t.slice(5)>'11-15'?1:0), Y=[]; for(let y=y0;y<=y1;y++) Y.push(y); return Y; };
  const pickKey=h=>`${st.cc}|${h.date}|${h.name}`;
  const counted=h=>st.pick[pickKey(h)]!=null?!!st.pick[pickKey(h)]:!h.optional;
  /* the days off that count: the region's, the extras ticked, and your own days off from the Calendar */
  const hols=()=>{ const rg=region(), ex=years().flatMap(y=>HOLS.extras(st.cc,rg,y));
    return [...HOLS.forRegion(raw,st.cc,rg),...ex].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0); };
  const own=()=>{ const p=H.load('plans',{}); return p&&typeof p==='object'?Object.entries(p).filter(([,ps])=>Array.isArray(ps)&&ps.some(x=>x&&x.off)).map(([d])=>d):[]; };

  /* the form */
  function form(){
    const sel=(id,opts,v)=>{ const e=$(id); e.innerHTML=opts.map(([k,l])=>`<option value="${H.esc(k)}"${String(k)===String(v)?' selected':''}>${H.esc(l)}</option>`).join(''); };
    const y=+today.slice(0,4);
    sel('doPeriod',[['12','Next 12 months'],[String(y),String(y)],[String(y+1),String(y+1)]],st.period);
    sel('doWeekend',[['',`Usual here (${weekend().map(d=>DOW[d]).join('–')})`],['6,0','Sat–Sun'],['5,6','Fri–Sat'],['0','Sunday only']],st.weekend);
    sel('doLeave',[1,2,3,4,5].map(n=>[n,n===1?'1 leave day':`${n} leave days`]),st.maxLeave);
    if(!st.weekend) $('doWeekend').options[0].textContent=`Usual here (${weekend().map(d=>DOW[d]).join('–')})`;
    $('doEvening').checked=!!st.evening;
    document.querySelectorAll('#doBefore .chip,#doAfter .chip,#doSort .chip').forEach(c=>{ const k=c.parentNode.id==='doBefore'?'before':c.parentNode.id==='doAfter'?'after':'sort';
      const on=String(st[k])===c.dataset.v; c.classList.toggle('on',on); c.setAttribute('aria-pressed',on); });
  }
  function regionBox(){
    const R=HOLS.regions(raw,st.cc), box=$('doRegionBox');
    box.hidden=!R.length; if(!R.length) return;
    const rg=region(), full=HOLS.FULL.has(st.cc);
    $('doRegion').innerHTML=(rg&&R.some(r=>r.code===rg)?'':`<option value="" ${rg?'':'selected'}>${full?'Pick your state…':'Elsewhere (national days only)'}</option>`)+
      R.map(r=>`<option value="${H.esc(r.code)}"${r.code===rg?' selected':''}>${H.esc(r.name)}</option>`).join('')+
      (full||!rg?'':'<option value="">Elsewhere (national days only)</option>');
    $('doRegionLbl').firstChild.textContent=st.cc==='US'||st.cc==='DE'||st.cc==='AT'||st.cc==='AU'?'State':st.cc==='CH'?'Canton':st.cc==='CA'?'Province':'Region';
  }

  /* one break: the days as a strip, the leave days marked */
  function strip(o,hd,wk){
    const cells=[]; for(let d=H.parse(o.s); H.fmt(d)<=o.e; d=H.add(d,1)){ const k=H.fmt(d), h=hd.get(k), w=wk.includes(d.getDay());
      const c=o.leaveDays.includes(k)?'lv':h?'hd':w?'wk':'own';
      cells.push(`<span class="do-d ${c}" title="${H.esc(nice(k)+(h?' · '+h.map(x=>x.name).join(', '):c==='lv'?' · leave day':c==='own'?' · your day off':''))}"><small>${DOW[d.getDay()]}</small>${d.getDate()}</span>`); }
    return `<div class="do-strip" aria-hidden="true">${cells.join('')}</div>`;
  }
  function optRow(p,o,i,hd,wk){
    const name=p.hols.map(h=>h.name).filter((n,k,A)=>A.indexOf(n)===k).slice(0,3).join(' + ');
    const out=st.evening&&o.eve>=today?o.eve:o.s;
    const leaveTxt=o.leave?`${o.leave===1?'Leave day':o.leave+' leave days'}: ${o.leaveDays.map(nice).join(', ')}`:'No leave day needed';
    const shareTxt=[`🏖️ ${name}`,`${niceTr(o.s)} – ${niceTr(o.e)}: ${o.days} gün tatil, ${o.leave?o.leave+' gün izinle ('+o.leaveDays.map(niceTr).join(', ')+')':'izin almadan'}`,
      `✈️ Çıkış: ${niceTr(out)}${out===o.eve?' akşamı':''}, dönüş: ${niceTr(o.e)}`].join('\n');
    const cal={title:`🏖️ ${name}`,events:[{kind:'off',name,ci:o.s,co:o.e,note:`${o.days} gün tatil, ${o.leave?o.leave+' gün izin: '+o.leaveDays.map(niceTr).join(', '):'izin gerekmez'}`}]};
    const fl='index.html?'+new URLSearchParams({start:out,end:o.e,trip:'rt'}).toString();
    return `<div class="do-opt${i===p.best?' best':''}${o.alt?' alt':''}">
      <div class="do-head"><b>${o.days} days off</b> <span class="do-for">${o.leave?`for ${o.leave} leave day${o.leave===1?'':'s'}`:'without leave days'}</span>${i===p.best?' <span class="do-star">⭐ Best value</span>':''}${o.alt?' <span class="muted">or</span>':''}
        <span class="do-when">${H.esc(nice(o.s))} – ${H.esc(nice(o.e))}</span></div>
      ${strip(o,hd,wk)}
      <p class="do-how">${H.esc(leaveTxt)}. ✈️ Out ${H.esc(nice(out))}${out===o.eve?' evening, after work':''}, back ${H.esc(nice(o.e))}.</p>
      <div class="do-act"><a class="btn sm primary" href="${H.esc(fl)}">✈️ Find flights</a>${SHARE.btn(shareTxt,'Share',cal)}</div>
    </div>`;
  }
  function render(){
    form(); regionBox();
    if(loading){ list.innerHTML='<p class="empty">Loading the public holidays…</p>'; return; }
    if(err){ list.innerHTML=`<p class="empty">${H.esc(err)} <button type="button" class="btn sm ghost" id="doRetry">Try again</button></p>`; $('doHols').innerHTML=''; return; }
    const [f,t]=span(), all=hols(), use=all.filter(counted), wk=weekend();
    const P=BRIDGE.plans({hols:use,from:f,to:t,weekend:wk,maxLeave:+st.maxLeave,own:own(),before:+st.before,after:+st.after,today});
    if(st.sort==='value') P.sort((x,y)=>{ const v=p=>{ const o=p.options[p.best>=0?p.best:0]; return o.leave?o.days/o.leave:o.days*10; }; return v(y)-v(x)||(x.date<y.date?-1:1); });
    const hd=new Map(); use.forEach(h=>{ if(!hd.has(h.date)) hd.set(h.date,[]); hd.get(h.date).push(h); });
    const R=HOLS.regions(raw,st.cc), rg=region(), where=R.length&&rg?`${HOLS.regionName(st.cc,rg)}, ${HOLS.countryName(st.cc)}`:HOLS.countryName(st.cc);
    $('doSum').innerHTML=P.length?`<b>${P.length} long break${P.length>1?'s':''}</b> in ${H.esc(where)}, ${H.esc(nice(f))} – ${H.esc(nice(t))}`+
      (R.length&&!rg?` · <span class="warn">pick your ${H.esc($('doRegionLbl').firstChild.textContent.toLowerCase())} above: some days off are only there</span>`:''):'';
    list.innerHTML=P.length?P.map(p=>`<article class="card do-card">
        <h3>${p.hols.slice(0,3).map(h=>`<span class="do-hol">${H.esc(h.name)} <small>${H.esc(nice(h.date))}</small></span>`).join('')}</h3>
        ${p.options.map((o,i)=>optRow(p,o,i,hd,wk)).join('')}
      </article>`).join(''):`<p class="empty">No public holiday on a working day ${H.esc(nice(f))} – ${H.esc(nice(t))}${st.cc==='TR'&&years().some(y=>!HOL.hasEid(y))?' (the Bayram dates of a later year are not published yet)':''}.</p>`;
    // every holiday of the period, each with a tick: untick one that is not a day off for you, tick a town's own
    const shown=all.filter(h=>h.date>=f&&h.date<=t);
    $('doHols').innerHTML=shown.length?shown.map(h=>{ const k=pickKey(h), w=wk.includes(H.parse(h.date).getDay());
      return `<li><label><input type="checkbox" data-k="${H.esc(k)}"${counted(h)?' checked':''}> <span class="do-hd">${H.esc(nice(h.date))}</span> <span>${H.esc(h.name)}${h.local?` <small class="muted">${H.esc(h.local)}</small>`:''}${h.note?` <em class="hc-note">${H.esc(h.note)}</em>`:''}${w?' <small class="muted">· on the weekend</small>':''}</span></label></li>`; }).join(''):'<li class="muted">None in this period.</li>';
    $('doTr').hidden=st.cc!=='TR';
  }
  async function load(){
    const my=loading=NET.begin('dayoff'); err=''; render();
    try{ const L=await Promise.all(years().map(y=>HOLS.year(st.cc,y,my)));
      if(loading!==my) return; raw=L.flat(); }
    catch(e){ if(loading!==my||(e&&e.name==='AbortError')) return; raw=[]; err='Could not load the public holidays (no connection?).'; }
    loading=null; render();
  }
  async function countries(){
    const L=await HOLS.countries().catch(()=>[{cc:'DE',name:'Germany'},{cc:'TR',name:'Türkiye'}]);
    if(!L.some(c=>c.cc===st.cc)) L.push({cc:st.cc,name:HOLS.countryName(st.cc)});
    $('doCountry').innerHTML=L.map(c=>`<option value="${H.esc(c.cc)}"${c.cc===st.cc?' selected':''}>${H.esc(c.name)}</option>`).join('');
  }

  $('doCountry').addEventListener('change',e=>{ st.cc=e.target.value; save(); load(); });
  $('doRegion').addEventListener('change',e=>{ st.region[st.cc]=e.target.value; save(); render(); });
  $('doPeriod').addEventListener('change',e=>{ st.period=e.target.value; save(); load(); });
  $('doWeekend').addEventListener('change',e=>{ st.weekend=e.target.value; save(); render(); });
  $('doLeave').addEventListener('change',e=>{ st.maxLeave=+e.target.value||4; save(); render(); });
  $('doEvening').addEventListener('change',e=>{ st.evening=e.target.checked; save(); render(); });
  ['doBefore','doAfter','doSort'].forEach(id=>$(id).addEventListener('click',e=>{ const c=e.target.closest('.chip'); if(!c) return;
    const k=id==='doBefore'?'before':id==='doAfter'?'after':'sort'; st[k]=k==='sort'?c.dataset.v:+c.dataset.v; save(); render(); }));
  $('doHols').addEventListener('change',e=>{ const b=e.target.closest('input[data-k]'); if(!b) return; st.pick[b.dataset.k]=b.checked; save(); render(); });
  list.addEventListener('click',e=>{ if(e.target.closest('#doRetry')) load(); });
  // "Find flights" keeps the trip's places, the dates come from the link
  countries().then(()=>{ $('doCountry').value=st.cc; });
  load();
}
document.addEventListener('DOMContentLoaded',daysOffPage);
