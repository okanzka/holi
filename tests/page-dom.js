/* A tiny fake DOM that runs the bus/train page scripts under node, so their pages can be tested without a browser. */
const fs=require('fs'), path=require('path'), vm=require('vm');
const REPO=path.join(__dirname,'..');
function el(id){ const cls=new Set(); const e={id,innerHTML:'',textContent:'',value:'',dataset:{},style:{},hidden:false,place:undefined,children:[],
  classList:{add:c=>cls.add(c),remove:c=>cls.delete(c),contains:c=>cls.has(c),toggle:(c,f)=>{ const on=f===undefined?!cls.has(c):!!f; on?cls.add(c):cls.delete(c); return on; }},
  _cls:cls, setAttribute(){}, getAttribute(){return null}, removeAttribute(){}, addEventListener(){}, removeEventListener(){}, focus(){}, select(){}, dispatchEvent(){},
  querySelector:()=>null, querySelectorAll:()=>[], appendChild(c){ return c; }, insertBefore(){}, prepend(){}, closest:()=>null, offsetTop:0,
  getBoundingClientRect:()=>({left:0,right:0,top:0,bottom:0}) };
  e.parentNode=e; return e; }
function makePage(files,{fetch,store={},search=''}){
  const els={}, listeners={};
  const document={ readyState:'loading', body:el('body'), documentElement:el('html'), activeElement:null, visibilityState:'visible',
    querySelector:s=>/^\.(nav|hero|toast|quota)/.test(s)?null:(els[s]||(els[s]=el(s))), querySelectorAll:()=>[], getElementById:id=>document.querySelector('#'+id),
    createElement:t=>el(t), addEventListener:(t,f)=>{ (listeners[t]=listeners[t]||[]).push(f); } };
  const localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};
  const win={ console, Intl, Date, Math, JSON, URLSearchParams, URL, setTimeout, clearTimeout, AbortController, Promise, Event:function(){}, 
    document, localStorage, fetch, location:{protocol:'http:',search,hash:'',href:''}, scrollTo(){}, addEventListener(){}, open:()=>null,
    matchMedia:()=>({matches:false}), navigator:{}, prompt:()=>null, performance:{getEntriesByType:()=>[]} };
  win.window=win; win.self=win; win.top=win; win.parent=win;
  const ctx=vm.createContext(win);
  const src=files.map(f=>fs.readFileSync(path.join(REPO,'js',f),'utf8')).join('\n;\n');
  vm.runInContext(src+'\n;this.__x={H,FLIX,TRANSIT,COSTS,placeBox};',ctx);
  return {win,document,els,store,fire:t=>(listeners[t]||[]).forEach(f=>{ try{ f({}); }catch(e){ if(!/setAttribute|offsetHeight/.test(e.message)) console.log('listener error:',e.message); } }),x:ctx.__x};
}
module.exports={makePage,el};
