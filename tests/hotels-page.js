/* Runs hotels.html's scripts (stays.js, hotels.js and the page's inline stay-planner script) in a vm with a Proxy fake DOM, so the Hotels page can be tested without a browser. */
const fs=require('fs'), path=require('path'), vm=require('vm');
const REPO=path.join(__dirname,'..');
function mkEl(name){
  const kids={}, cls=new Set();
  const base={ _name:name, innerHTML:'', textContent:'', value:'', dataset:{}, style:{}, hidden:false, isConnected:true, checked:false, disabled:false,
    classList:{add:c=>cls.add(c),remove:c=>cls.delete(c),contains:c=>cls.has(c),toggle:(c,f)=>{const on=f===undefined?!cls.has(c):!!f; on?cls.add(c):cls.delete(c); return on;}},
    _cls:cls, setAttribute(){}, getAttribute(){return null}, removeAttribute(){}, addEventListener(){}, removeEventListener(){}, focus(){}, scrollIntoView(){}, reset(){},
    querySelector(s){ return kids[s]||(kids[s]=mkEl(name+' '+s)); }, querySelectorAll:()=>[], appendChild(c){return c;}, remove(){}, closest:()=>null,
    getBoundingClientRect:()=>({left:0,right:0,top:0,bottom:0}) };
  base.parentNode=base;
  return new Proxy(base,{ get(t,p){ if(p in t||typeof p==='symbol') return t[p]; if(/^(city|ci|co|adults|children|rooms|budget|name|site|price|rating|area|link|total|plan|off)$/.test(p)) return t[p]=mkEl(name+'.'+p); return undefined; } });
}
function page({store={},hash='',fetchImpl,today}){
  const els={}, listeners={};
  const document={ body:mkEl('body'), documentElement:mkEl('html'), visibilityState:'visible', head:mkEl('head'),
    querySelector:s=>/^\.(nav|toast)/.test(s)?null:(els[s]||(els[s]=mkEl(s))), querySelectorAll:()=>[], getElementById:id=>document.querySelector('#'+id),
    createElement:t=>mkEl(t), addEventListener:(t,f)=>{ (listeners[t]=listeners[t]||[]).push(f); } };
  document.body.dataset.page='hotels';
  const localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};
  const calls=[];
  const fetch=async(url,o)=>{ const u=new URL(String(url),'http://h'); calls.push(u.pathname+'?'+u.searchParams); return fetchImpl(u,o); };
  const win={ console, Intl, Date, Math, JSON, URLSearchParams, URL, setTimeout, clearTimeout, AbortController, Promise,
    document, localStorage, fetch, location:{protocol:'http:',search:'',hash,href:''}, scrollTo(){}, addEventListener(){}, open:()=>null,
    matchMedia:()=>({matches:false}), navigator:{}, confirm:()=>true, MutationObserver:class{observe(){}disconnect(){}} };
  win.window=win; win.self=win; win.top=win;
  const ctx=vm.createContext(win);
  const html=fs.readFileSync(path.join(REPO,'hotels.html'),'utf8'), inline=html.match(/<script>\s*(const showWizard[\s\S]*?)<\/script>/)[1];
  const src=['airports.js','common.js','stays.js','hotels.js'].map(f=>fs.readFileSync(path.join(REPO,'js',f),'utf8')).join('\n;\n')+'\n;'+inline+'\n;this.__x={H,STAYS,COSTS};';
  vm.runInContext(src,ctx);
  return {win,document,els,store,calls,x:ctx.__x,fire:async t=>{ for(const f of listeners[t]||[]) f({}); await new Promise(r=>setTimeout(r,200)); }};
}
const J=v=>JSON.stringify(v);
const okFetch=props=>async u=>{ const p=u.pathname; let body;
  if(p==='/tp/health') body={hotels:true,freeHotels:true};
  else if(p==='/hotels/country') body={ok:true,country:null,cities:[]};
  else if(p==='/hotels/search'||p==='/hotels/free') body={ok:true,at:Date.now(),properties:props(u)};
  else if(p==='/geo/city') body={ok:true,lat:1,lon:1};
  else if(p==='/serpapi/usage') body={ok:true,used:10,limit:250};
  else body={};
  return {ok:true,status:200,json:async()=>body}; };
module.exports={page,okFetch,J,mkEl};
