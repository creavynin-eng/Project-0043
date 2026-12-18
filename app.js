'use strict';
const $=(s,e=document)=>e.querySelector(s);
const h=(t,a={},...k)=>{const e=document.createElement(t);for(const[n,v]of Object.entries(a)){if(n.startsWith('on'))e.addEventListener(n.slice(2),v);else if(v!==false&&v!=null)e.setAttribute(n,v===true?'':v)}e.append(...k.flat().filter(x=>x!=null&&x!==false));return e};
const P={back:'<path d="M15 5l-7 7 7 7"/>',gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',plus:'<path d="M12 5v14M5 12h14"/>'};
const icon=p=>{const s=h('span',{class:'ic'});s.innerHTML=`<svg viewBox="0 0 24 24">${P[p]}</svg>`;return s};

/* settings */
const S=Object.assign({theme:'auto',mode:'page',dir:'ltr',fit:'screen'},JSON.parse(localStorage.getItem('lb-s')||'{}'));
const applyTheme=()=>{document.documentElement.dataset.theme=S.theme;const dark=S.theme==='dark'||(S.theme==='auto'&&matchMedia('(prefers-color-scheme:dark)').matches);$('meta[name=theme-color]').content=dark?'#26262a':'#f4f1ec'};
const save=()=>{localStorage.setItem('lb-s',JSON.stringify(S));applyTheme()};
const seg=(label,key,opts,on)=>h('div',{class:'field'},h('div',{class:'lbl'},label),h('div',{class:'seg'},opts.map(([v,t])=>h('button',{class:S[key]===v?'on':'',onclick:e=>{S[key]=v;save();[...e.currentTarget.parentNode.children].forEach(c=>c.classList.toggle('on',c===e.currentTarget));on&&on()}},t))));
const readerSegs=on=>[seg('Reading mode','mode',[['page','Page by page'],['scroll','Scroll']],on),seg('Direction','dir',[['ltr','Left to right'],['rtl','Right to left']],on),seg('Page fit','fit',[['screen','Fit screen'],['width','Fit width']],on)];

/* storage */
const DB=new Promise((ok,no)=>{const r=indexedDB.open('longbox',1);r.onupgradeneeded=()=>{r.result.createObjectStore('books',{keyPath:'id'});r.result.createObjectStore('pages')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const idb=(store,mode,fn)=>DB.then(d=>new Promise((ok,no)=>{const t=d.transaction(store,mode);const r=fn(t.objectStore(store));t.oncomplete=()=>ok(r&&r.result);t.onerror=()=>no(t.error)}));
const pkey=(id,i)=>id+':'+String(i).padStart(5,'0');
const putBook=b=>idb('books','readwrite',s=>s.put(b));
let books=[],q='',sort='recent',urls=new Map(),deferred=null;
const coverUrl=b=>{if(!b.cover)return null;if(!urls.has(b.id))urls.set(b.id,URL.createObjectURL(b.cover));return urls.get(b.id)};
const dropUrl=id=>{if(urls.has(id))URL.revokeObjectURL(urls.get(id));urls.delete(id)};
const coverEl=b=>{const u=coverUrl(b);const pct=b.pages?Math.round((b.page+1)/b.pages*100):0;return h('div',{class:'cv'},u?h('img',{src:u,alt:'',loading:'lazy'}):'No cover',b.opened&&b.page>0?h('i',{style:`width:${pct}%`}):null)};
const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(t._);t._=setTimeout(()=>t.classList.remove('on'),2800)};
const dlg=$('#dlg');
const openDlg=n=>{dlg.replaceChildren(n);if(!dlg.open)dlg.showModal()};
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
dlg.addEventListener('close',()=>{if(!location.hash||location.hash==='#/')fillGrid()});

/* archives */
const IMG=/\.(jpe?g|png|webp|gif|avif|bmp)$/i,ARC=/\.(cbr|cbz|rar|zip)$/i,JUNK=/(^|[\\/])(__MACOSX|\._|\.DS_Store|Thumbs\.db)/;
const nat=(a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'});
const mime=n=>({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',avif:'image/avif',bmp:'image/bmp'})[n.split('.').pop().toLowerCase()];
async function openArchive(file){
  const buf=await file.arrayBuffer(),u=new Uint8Array(buf);
  if(u[0]===0x50&&u[1]===0x4b){
    const z=await JSZip.loadAsync(buf);
    const names=Object.keys(z.files).filter(n=>!z.files[n].dir&&!JUNK.test(n)).sort(nat);
    const imgs=names.filter(n=>IMG.test(n)),arcs=names.filter(n=>ARC.test(n));
    if(!imgs.length&&arcs.length)return{nested:await Promise.all(arcs.map(async n=>new File([await z.files[n].async('blob')],n.split('/').pop())))};
    if(!imgs.length)throw Error('No images found in this file.');
    return{blobs:async()=>{const o=[];for(const n of imgs)o.push(new Blob([await z.files[n].async('arraybuffer')],{type:mime(n)}));return o}};
  }
  if(u[0]===0x52&&u[1]===0x61&&u[2]===0x72){
    const{createExtractorFromData}=await import('./unrar.js');
    const wasmBinary=await(await fetch('unrar.wasm')).arrayBuffer();
    const ex=await createExtractorFromData({wasmBinary,data:u});
    const imgs=[...ex.getFileList().fileHeaders].filter(f=>!f.flags.directory).map(f=>f.name).filter(n=>!JUNK.test(n)&&IMG.test(n)).sort(nat);
    if(!imgs.length)throw Error('No images found in this file.');
    return{blobs:async()=>{const m={};for(const f of ex.extract({files:imgs}).files)m[f.fileHeader.name]=new Blob([f.extraction.data],{type:mime(f.fileHeader.name)});return imgs.map(n=>m[n])}};
  }
  throw Error('This is not a CBR, CBZ or ZIP file.');
}
async function makeCover(blob){
  try{const bm=await createImageBitmap(blob),k=Math.min(1,360/bm.width),c=document.createElement('canvas');c.width=Math.round(bm.width*k);c.height=Math.round(bm.height*k);c.getContext('2d').drawImage(bm,0,0,c.width,c.height);return await new Promise(r=>c.toBlob(r,'image/jpeg',.82))}catch{return null}
}
const clean=n=>n.replace(/\.[^.]+$/,'').replace(/[_]+/g,' ').replace(/\s+/g,' ').trim()||'Untitled';

/* add comics */
function bookRow(b){
  const th=h('div',{class:'cv'});const paint=()=>th.replaceWith(coverEl(b));
  const name=h('input',{class:'name',value:b.title,'aria-label':'Title',onchange:()=>{b.title=name.value.trim()||'Untitled';name.value=b.title;putBook(b)}});
  const row=h('div',{class:'row'},coverEl(b),h('div',{class:'grow'},name,h('div',{class:'muted'},b.pages+' pages'),h('div',{class:'acts'},
    h('button',{onclick:()=>pickCover(b,()=>row.firstChild.replaceWith(coverEl(b)))},'Change cover'),
    h('button',{onclick:async()=>{b.cover=null;dropUrl(b.id);await putBook(b);row.firstChild.replaceWith(coverEl(b))}},'No cover'))));
  return row;
}
function pickCover(b,done){
  const i=h('input',{type:'file',accept:'image/*',onchange:async()=>{const f=i.files[0];if(!f)return;const c=await makeCover(f);if(!c)return toast('Could not read that image.');b.cover=c;dropUrl(b.id);await putBook(b);done()}});i.click();
}
async function ingest(file,list){
  const row=h('div',{class:'row'},h('div',{class:'grow'},h('div',{class:'muted'},'Reading '+file.name+'…')));list.append(row);
  try{
    const arc=await openArchive(file);
    if(arc.nested){row.remove();for(const n of arc.nested)await ingest(n,list);return}
    const blobs=await arc.blobs(),id=crypto.randomUUID(),cover=await makeCover(blobs[0]);
    const b={id,title:clean(file.name),pages:blobs.length,page:0,added:Date.now(),opened:0,cover};
    await idb('pages','readwrite',s=>{blobs.forEach((bl,i)=>s.put(bl,pkey(id,i)))});
    await putBook(b);books.push(b);row.replaceWith(bookRow(b));
    navigator.storage?.persist?.();
  }catch(e){row.replaceChildren(h('div',{class:'grow'},h('b',{},file.name),h('div',{class:'err'},e.message||'Could not read this file.')))}
}
function addDialog(){
  const list=h('div',{class:'queue'});
  const input=h('input',{type:'file',multiple:true,accept:'.cbr,.cbz,.rar,.zip',hidden:true,onchange:async()=>{const fs=[...input.files];input.value='';for(const f of fs)await ingest(f,list)}});
  openDlg(h('div',{class:'sheet'},h('h2',{},'Add comics'),h('p',{class:'muted'},'Choose CBR or CBZ files, one or many. A ZIP with several comics inside also works. Cover and title are filled in for you and can be changed.'),
    h('button',{class:'btn primary',onclick:()=>input.click()},'Choose files'),list,input,h('button',{class:'btn',onclick:()=>dlg.close()},'Done')));
}

/* library */
const stateText=b=>b.opened&&b.page>0?(b.page>=b.pages-1?'Finished':`Page ${b.page+1} of ${b.pages}`):'Not started';
function sorted(){
  const f=books.filter(b=>b.title.toLowerCase().includes(q.toLowerCase()));
  return f.sort(sort==='az'?(a,b)=>nat(a.title,b.title):(a,b)=>(b.opened||b.added)-(a.opened||a.added));
}
function fillGrid(){
  const g=$('#grid');if(!g)return;const list=sorted();
  if(!books.length)return g.replaceChildren(h('div',{class:'empty'},h('h2',{},'Your shelf is empty'),h('p',{class:'muted'},'Add a CBR or CBZ file to start reading.'),h('button',{class:'btn primary',onclick:addDialog},'Add comics')));
  if(!list.length)return g.replaceChildren(h('p',{class:'muted'},'No comics match “'+q+'”.'));
  g.replaceChildren(...list.map(b=>h('button',{class:'card',onclick:()=>bookSheet(b)},coverEl(b),h('div',{class:'t'},b.title),h('div',{class:'muted'},stateText(b)))));
  const hero=$('#hero');if(hero){const c=books.filter(b=>b.opened&&b.page>0&&b.page<b.pages-1).sort((a,b)=>b.opened-a.opened)[0];
    hero.replaceChildren(...(c?[h('button',{class:'hero',onclick:()=>read(c,c.page)},h('div',{class:'cv'},...coverEl(c).childNodes),h('div',{class:'grow'},h('b',{},c.title),h('div',{class:'muted'},`Page ${c.page+1} of ${c.pages}`),h('span',{class:'go'},'Continue reading')))]:[]))}
}
function libView(){
  const v=$('#view');v.className='';
  const search=h('input',{type:'search',placeholder:'Search your comics','aria-label':'Search',value:q,oninput:e=>{q=e.target.value;fillGrid()}});
  const sb=h('button',{class:'btn',onclick:e=>{sort=sort==='recent'?'az':'recent';e.target.textContent=sort==='recent'?'Recent':'A to Z';fillGrid()}},sort==='recent'?'Recent':'A to Z');
  v.replaceChildren(
    h('header',{class:'top'},h('h1',{},'Longbox'),deferred&&h('button',{class:'btn',onclick:install},'Install app'),h('button',{class:'iconbtn','aria-label':'Settings',onclick:()=>location.hash='#/settings'},icon('gear'))),
    h('div',{class:'wrap'},books.length?h('div',{class:'tools'},search,sb):null,h('div',{id:'hero'}),h('div',{id:'grid',class:books.length?'grid':''})),
    h('button',{class:'fab',onclick:addDialog},icon('plus'),'Add comics'));
  fillGrid();
}
function bookSheet(b){
  const started=b.page>0&&b.page<b.pages-1,done=b.opened&&b.page>=b.pages-1;let armed=false;
  const name=h('input',{class:'name',value:b.title,'aria-label':'Title',onchange:()=>{b.title=name.value.trim()||'Untitled';name.value=b.title;putBook(b);fillGrid()}});
  const del=h('button',{class:'btn danger',onclick:async()=>{if(!armed){armed=true;del.textContent='Tap again to delete';return}
    await idb('pages','readwrite',s=>s.delete(IDBKeyRange.bound(b.id+':',b.id+':\uffff')));await idb('books','readwrite',s=>s.delete(b.id));dropUrl(b.id);books=books.filter(x=>x!==b);dlg.close();libView();toast('Deleted')}},'Delete');
  openDlg(h('div',{class:'sheet'},
    h('div',{class:'sh-top'},coverEl(b),h('div',{class:'grow'},name,h('div',{class:'muted'},b.pages+' pages'),h('div',{class:'muted'},stateText(b)),b.opened&&b.page>0?h('div',{class:'bar'},h('i',{style:`width:${Math.round((b.page+1)/b.pages*100)}%`})):null)),
    h('button',{class:'btn primary',onclick:()=>read(b,started?b.page:0)},started?`Continue from page ${b.page+1}`:done?'Read again':'Start reading'),
    started&&h('button',{class:'btn',onclick:()=>read(b,0)},'Start from the beginning'),
    h('div',{class:'two'},h('button',{class:'btn',onclick:()=>pickCover(b,()=>{dlg.close();fillGrid()})},'Change cover'),del)));
}
const read=(b,p)=>{b.page=p;dlg.close();location.hash='#/read/'+b.id};
async function install(){if(!deferred)return;deferred.prompt();await deferred.userChoice;deferred=null;route()}

/* settings page */
function settingsView(){
  const v=$('#view');v.className='';
  const usage=h('p',{class:'muted'},'Checking storage…');
  navigator.storage?.estimate?.().then(e=>{usage.textContent=`Using ${(e.usage/1048576).toFixed(0)} MB on this device for ${books.length} comic${books.length===1?'':'s'}.`});
  let armed=false;const wipe=h('button',{class:'btn danger',onclick:async()=>{if(!armed){armed=true;wipe.textContent='Tap again to delete everything';return}
    await idb('pages','readwrite',s=>s.clear());await idb('books','readwrite',s=>s.clear());[...urls.keys()].forEach(dropUrl);books=[];toast('Library cleared');location.hash='#/'}},'Delete all comics');
  v.replaceChildren(h('header',{class:'top'},h('button',{class:'iconbtn','aria-label':'Back',onclick:()=>history.length>1?history.back():location.hash='#/'},icon('back')),h('h1',{class:'sm'},'Settings')),
    h('div',{class:'wrap'},
      h('section',{class:'sec'},h('h2',{},'Appearance'),seg('Theme','theme',[['auto','Auto'],['light','Light'],['dark','Dark']])),
      h('section',{class:'sec'},h('h2',{},'Reading'),...readerSegs()),
      h('section',{class:'sec'},h('h2',{},'App'),deferred?h('button',{class:'btn primary',onclick:install},'Install Longbox'):h('p',{class:'muted'},'Use the browser menu and choose Install app or Add to Home screen to install Longbox.')),
      h('section',{class:'sec'},h('h2',{},'Your data'),h('p',{class:'muted'},'Comics, covers and reading progress are stored only on this device, inside the browser. Clearing site data or uninstalling the app removes them.'),usage,
        h('button',{class:'btn',onclick:async()=>toast(await navigator.storage?.persist?.()?'Storage will be kept':'The browser did not grant this')},'Protect from automatic cleanup'),wipe)));
}

/* reader */
let stop=null;
async function readerView(id){
  const b=books.find(x=>x.id===id);if(!b){location.hash='#/';return}
  const v=$('#view');v.className='';const n=b.pages;let cur=Math.max(0,Math.min(b.page,n-1)),tok=0,timer;
  const cache=new Map();
  const url=i=>{if(i<0||i>=n)return;if(!cache.has(i))cache.set(i,idb('pages','readonly',s=>s.get(pkey(b.id,i))).then(bl=>URL.createObjectURL(bl)));return cache.get(i)};
  const persist=()=>{clearTimeout(timer);timer=setTimeout(flush,500)};
  const flush=()=>{clearTimeout(timer);b.page=cur;b.opened=Date.now();putBook(b)};
  const rtl=S.dir==='rtl',scroll=S.mode==='scroll';
  const root=h('div',{class:'reader'});
  const cnt=h('span',{class:'cnt'}),seek=h('input',{type:'range',min:0,max:n-1,value:cur,'aria-label':'Page'});
  const stage=h('div',{class:'stage '+(scroll?'scroll':'fit-'+S.fit)});
  const setCur=i=>{cur=i;seek.value=i;cnt.textContent=`${i+1} / ${n}`;persist()};
  let go,pgs=[],io1,io2;
  if(!scroll){
    const img=h('img',{alt:'',draggable:false});stage.append(img);
    const trim=()=>{for(const[i,p]of cache)if(Math.abs(i-cur)>3){p.then(u=>URL.revokeObjectURL(u));cache.delete(i)}};
    go=async i=>{i=Math.max(0,Math.min(n-1,i));const t=++tok;setCur(i);const u=await url(i);if(t!==tok)return;img.src=u;stage.scrollTo(0,0);url(i+1);url(i-1);trim()};
    const step=d=>go(cur+(rtl?-d:d));
    stage.addEventListener('click',e=>{const x=e.clientX/innerWidth;if(x<.3)step(-1);else if(x>.7)step(1);else root.classList.toggle('hide')});
    let sx,sy;stage.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY},{passive:true});
    stage.addEventListener('touchend',e=>{if((visualViewport?.scale||1)>1.05)return;const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;if(Math.abs(dx)>60&&Math.abs(dx)>1.5*Math.abs(dy)){e.preventDefault();step(dx<0?1:-1)}});
    var key=e=>{if(e.key==='ArrowRight')step(1);else if(e.key==='ArrowLeft')step(-1);else if(e.key===' '){e.preventDefault();step(1)}else if(e.key==='Escape')history.back()};
  }else{
    const load=async(pg)=>{if(pg.dataset.on)return;pg.dataset.on=1;const i=+pg.dataset.i,im=h('img',{alt:'',onload:()=>pg.style.minHeight='auto'});im.src=await url(i);pg.replaceChildren(im)};
    pgs=Array.from({length:n},(_,i)=>h('div',{class:'pg','data-i':i}));stage.append(...pgs);
    io1=new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting&&load(e.target)),{root:stage,rootMargin:'150% 0px'});
    io2=new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting&&setCur(+e.target.dataset.i)),{root:stage,rootMargin:'-50% 0px -50% 0px'});
    pgs.forEach(p=>{io1.observe(p);io2.observe(p)});
    go=async i=>{i=Math.max(0,Math.min(n-1,i));await load(pgs[i]);pgs[i].scrollIntoView();setCur(i)};
    stage.addEventListener('click',()=>root.classList.toggle('hide'));
    var key=e=>{if(e.key==='Escape')history.back()};
  }
  seek.addEventListener('input',()=>{cnt.textContent=`${+seek.value+1} / ${n}`});
  seek.addEventListener('change',()=>go(+seek.value));
  const rerender=()=>{flush();stop();readerView(id)};
  root.append(stage,
    h('div',{class:'rbar rtop'},h('button',{class:'iconbtn','aria-label':'Back to library',onclick:()=>history.length>1?history.back():location.hash='#/'},icon('back')),h('div',{class:'ttl'},b.title),cnt,
      h('button',{class:'iconbtn','aria-label':'Reader settings',onclick:()=>openDlg(h('div',{class:'sheet'},h('h2',{},'Reader settings'),...readerSegs(()=>{dlg.close();rerender()}),h('button',{class:'btn',onclick:()=>dlg.close()},'Close')))},icon('gear'))),
    h('div',{class:'rbar rbot'+(rtl?' rtl':'')},seek));
  v.replaceChildren(root);
  document.addEventListener('keydown',key);
  stop=()=>{document.removeEventListener('keydown',key);flush();io1&&io1.disconnect();io2&&io2.disconnect();cache.forEach(p=>p.then(u=>URL.revokeObjectURL(u)));cache.clear()};
  go(cur);
  setTimeout(()=>root.classList.add('hide'),1800);
}

/* router */
function route(){
  stop&&stop();stop=null;
  const m=location.hash.match(/^#\/read\/(.+)$/);
  if(m)readerView(m[1]);else if(location.hash==='#/settings')settingsView();else libView();
}
addEventListener('hashchange',route);
addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;if(!location.hash.startsWith('#/read'))route()});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',applyTheme);
applyTheme();
idb('books','readonly',s=>s.getAll()).then(r=>{books=r||[];route()});
if('serviceWorker'in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js'));
