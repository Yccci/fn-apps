'use strict';
// Desktop configuration is separate from bookmark data. No external grid library.
const MAX_DESKTOP_TILES=2000, MAX_DESKTOP_ROW=6000, AUTO_GROUP_LIMIT=80, GROUP_PAGE_SIZE=36;
const desktopDefaults=()=>({schema:1,background:'mist',wallpaper:'',color:'#243c4d',blur:0,shade:20,opacity:74,radius:22,iconSize:52,gap:16,labels:true,dots:true,favicons:true,faviconMode:'auto',tiles:[],order:[],icons:{}});
let desktop=desktopDefaults(),savedDesktop=null,savedLocalAppearance=null,desktopEditing=false,desktopReady=false,desktopSaving=false,desktopReadOnly=false,desktopDrag=null,iconEditing=null;
const cloneDesktop=x=>JSON.parse(JSON.stringify(x));
const grid=$('desktop-grid'), dashboard=$('dashboard');
function categoryOf(b){return b.category||'未分类';}
function orderedBookmarks(rows){
 const ranks=new Map(desktop.order.map((id,i)=>[id,i]));
 return [...rows].sort((a,b)=>(ranks.get(a.id)??1e6)-(ranks.get(b.id)??1e6));
}
function overlap(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
function fits(t,used){return t.x>=0&&t.y>=0&&t.x+t.w<=6&&t.y<=MAX_DESKTOP_ROW&&!used.some(u=>overlap(t,u));}
function firstCell(t,used){
 const cells=new Set();
 for(const u of used)for(let y=u.y;y<u.y+u.h;y++)for(let x=u.x;x<u.x+u.w;x++)cells.add(y*6+x);
 for(let y=0;y<=MAX_DESKTOP_ROW;y++)for(let x=0;x<=6-t.w;x++){
  let free=true;
  for(let yy=y;yy<y+t.h&&free;yy++)for(let xx=x;xx<x+t.w;xx++)if(cells.has(yy*6+xx)){free=false;break;}
  if(free)return {...t,x,y};
 }
 throw Error('桌面空间不足');
}
function placeTile(t,x,y){
 const old=cloneDesktop(desktop.tiles);
 try{
  t.x=Math.max(0,Math.min(6-t.w,x));t.y=Math.max(0,Math.min(MAX_DESKTOP_ROW,y));
  const used=[t];
  for(const other of desktop.tiles.filter(z=>z!==t&&!z.hidden).sort((a,b)=>a.y-b.y||a.x-b.x)){
   if(!fits(other,used))Object.assign(other,firstCell(other,used));
   used.push(other);
  }
 }catch(e){desktop.tiles=old;throw e;}
}
function addTile(kind,ref='',w=2,h=2){
 const existing=desktop.tiles.find(t=>t.kind===kind&&t.ref===ref);
 if(existing){if(existing.hidden){existing.hidden=false;placeTile(existing,existing.x,existing.y);}return existing;}
 if(desktop.tiles.length>=MAX_DESKTOP_TILES)throw Error('组件数量已达上限');
 const t={id:'t-'+(crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2)),kind,ref,x:0,y:0,w,h,hidden:false};
 Object.assign(t,firstCell(t,desktop.tiles.filter(z=>!z.hidden)));desktop.tiles.push(t);return t;
}
function reconcileDesktop(){
 const ids=new Set(items.map(b=>b.id)),groups=new Set(items.map(categoryOf));
 desktop.order=desktop.order.filter(id=>ids.has(id));
 const ordered=new Set(desktop.order);
 for(const b of items)if(!ordered.has(b.id)){desktop.order.push(b.id);ordered.add(b.id);}
 desktop.tiles=desktop.tiles.filter(t=>t.kind==='status'?false:t.kind==='bookmark'?ids.has(t.ref):t.kind==='group'?groups.has(t.ref):true);
 if(!desktop.faviconMode){desktop.faviconMode='auto';desktop.favicons=true;}
 for(const id of Object.keys(desktop.icons))if(!ids.has(id))delete desktop.icons[id];
 const fresh=desktop.tiles.length===0;
 for(const kind of ['clock','search'])if(desktop.tiles.length<MAX_DESKTOP_TILES&&!desktop.tiles.some(t=>t.kind===kind)){
  const t=addTile(kind,'',kind==='clock'?6:kind==='search'?4:2,1);
  if(fresh&&kind==='search')placeTile(t,1,1);
 }
 const existingGroups=new Set(desktop.tiles.filter(t=>t.kind==='group').map(t=>t.ref));
 for(const g of groups){
  if(existingGroups.size>=AUTO_GROUP_LIMIT||desktop.tiles.length>=MAX_DESKTOP_TILES)break;
  if(!existingGroups.has(g)){addTile('group',g,3,2);existingGroups.add(g);}
 }
 // Extra categories remain accessible via the paged overflow shelf and search.

}
function themeDesktop(config = desktop){
 dashboard.dataset.wall=config.background;
 for(const [k,v] of Object.entries({gap:config.gap+'px',radius:config.radius+'px',icon:config.iconSize+'px',opacity:config.opacity+'%',shade:config.shade/100,blur:config.blur+'px',color:config.color}))dashboard.style.setProperty('--desk-'+k,String(v));
 const wall=$('desktop-wallpaper');
 const source=config.background==='image'?config.wallpaper:'';
 if(source){if(wall.getAttribute('src')!==source)wall.src=source;wall.hidden=false;}
 else{wall.removeAttribute('src');wall.hidden=true;}
}
function activateBookmark(b){
 if(desktopEditing)return;
 open(b.url);
}
function bookmarkIcon(b){
 const badge=el('span','','desktop-icon');
 let hash=0;for(const c of b.name)hash=(hash*31+c.charCodeAt(0))>>>0;
 badge.dataset.color=String(hash%8);
 const initials=el('span',Array.from(b.name.trim()).slice(0,2).join('').toUpperCase());
 badge.append(initials);
 let src=desktop.icons[b.id]?.image;
 if(!src&&desktop.favicons){try{src=new URL('/favicon.ico',b.url).href;}catch{}}
 if(src){
  const img=document.createElement('img');img.alt='';img.referrerPolicy='no-referrer';img.loading='lazy';
  img.onload=()=>{initials.hidden=true;badge.classList.add('has-site-icon');};img.onerror=()=>{img.remove();initials.hidden=false;badge.classList.remove('has-site-icon');};
  img.draggable=false;img.src=src;badge.append(img);
 }
 const r=results.get(b.id);
 if(desktop.dots){const dot=el('span','','desktop-dot '+(r?.state==='reachable'?'good':r&&r.state!=='checking'?'bad':''));dot.title=status(b);badge.append(dot);}
 return badge;
}
function bookmarkNode(b,group){
 const node=el('div','','desk-bookmark');
 const btn=button('',b.name+' · '+status(b),()=>activateBookmark(b),'desk-launch');
 btn.append(bookmarkIcon(b));if(desktop.labels)btn.append(el('span',b.name,'desk-label'));
 if(desktopEditing)btn.classList.add('desk-launch-editing');
 node.dataset.bookmark = b.id;
 node.append(btn);
 const menu=button('⋯','书签选项：'+b.name,e=>bookmarkActions(b,e.currentTarget),'desk-more');
 node.append(menu);
 node.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();bookmarkActions(b,btn,e);});
 let hold;
 const release = () => clearTimeout(hold);
 btn.addEventListener('pointerdown', e => {
   if (e.pointerType !== 'touch' || desktopEditing) return;
   hold = setTimeout(() => bookmarkActions(b,btn,e), 520);
 });
 for (const event of ['pointermove','pointerup','pointercancel','contextmenu']) btn.addEventListener(event,release);
 if(desktopEditing){
  node.draggable=true;
  node.addEventListener('dragstart',e=>{e.stopPropagation();desktopDrag={type:'bookmark',id:b.id};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',b.id);});
  node.addEventListener('dragend',()=>desktopDrag=null);
  node.addEventListener('dragover',e=>{if(desktopDrag?.type==='bookmark'){e.preventDefault();e.stopPropagation();}});
  node.addEventListener('drop',e=>{if(desktopDrag?.type==='bookmark'){e.preventDefault();e.stopPropagation();const id=desktopDrag.id;desktopDrag=null;moveBookmark(id,b.id,group);}});
  const move=el('div','','desk-order');
  move.append(button('←','书签向前移动',()=>stepBookmark(b,-1)),button('→','书签向后移动',()=>stepBookmark(b,1)));
  node.append(move);
 }
 return node;
}
function stepBookmark(b,delta){
 const rows=orderedBookmarks(items.filter(x=>categoryOf(x)===categoryOf(b)));
 const i=rows.findIndex(x=>x.id===b.id),other=rows[i+delta];
 if(other){const a=desktop.order.indexOf(b.id),z=desktop.order.indexOf(other.id);[desktop.order[a],desktop.order[z]]=[desktop.order[z],desktop.order[a]];render();}
}
async function moveBookmark(id,before,group){
 if(!desktopEditing||desktopSaving||id===before)return;
 const b=items.find(x=>x.id===id);if(!b)return;
 if(group!==categoryOf(b)){
  if(!await askUser('移动到「'+group+'」分类？分类更改将立即保存，不受桌面取消编辑影响。'))return;
  try{await api('bookmarks/'+id,'PUT',{name:b.name,url:b.url,category:group==='未分类'?'':group});await load();}
  catch(e){note('移动分类失败：'+e.message);return;}
 }
 desktop.order=desktop.order.filter(x=>x!==id);
 const at=desktop.order.indexOf(before);
 desktop.order.splice(at<0?desktop.order.length:at,0,id);render();
}
function tileTitle(t){
 return t.kind==='clock'?'时间与日期':t.kind==='search'?'快速搜索':t.kind==='group'?t.ref:(items.find(b=>b.id===t.ref)?.name||'书签');
}
function editTileControls(t,head){
 if(!desktopEditing)return;
 const controls=el('div','','tile-tools');
 const move=button('⠿','拖动组件',()=>{},'tile-handle');
 controls.append(move,button('⚙','位置与尺寸',()=>openTileOptions(t)),button('×','隐藏组件',()=>{t.hidden=true;renderDesktop();}));
 head.append(controls);
}
function renderTile(t,rowsByGroup,rowsByID){
 const node=el('article','','desk-tile tile-'+t.kind);
 node.style.setProperty('--x',String(t.x+1));node.style.setProperty('--y',String(t.y+1));node.style.setProperty('--w',String(t.w));node.style.setProperty('--h',String(t.h));
 const head=el('div','','tile-head');head.append(el('span',tileTitle(t),'tile-title'));editTileControls(t,head);node.append(head);
 if(t.kind==='group'&&!activeGroup&&!desktopEditing&&!$('search').value.trim()){
  const collapsed=!activeGroup && collapsedGroups.has(t.ref);
  node.classList.toggle('desk-group-collapsed',collapsed);
  const toggle=button(collapsed?'›':'⌄',collapsed?'展开 '+t.ref:'折叠 '+t.ref,()=>{
   if(collapsedGroups.has(t.ref))collapsedGroups.delete(t.ref);else collapsedGroups.add(t.ref);
   try{localStorage.setItem('webdock-collapsed-groups',JSON.stringify([...collapsedGroups]));}catch{}
   renderDesktop();
  },'desk-group-toggle');
  toggle.setAttribute('aria-expanded',String(!collapsed));head.append(toggle);
 }
 if(t.kind==='clock'){
  node.append(el('div','','desk-clock'),el('div','','desk-date'));
 }else if(t.kind==='search'){
  const form=el('form','','desk-search'),input=document.createElement('input');input.placeholder='搜索书签或输入网址';input.value=$('search').value;input.setAttribute('aria-label','桌面搜索');
  input.oninput=()=>{$('search').value=input.value;renderSidebarOnly();};
  form.onsubmit=e=>{e.preventDefault();runCommand(input.value.trim());};
  form.append(input,button('↵','打开地址或搜索',()=>form.requestSubmit(),'desk-action'));node.append(form);
 }else if(t.kind==='group'){
  const body=el('div','','desk-apps');const bs=rowsByGroup.get(t.ref)||[];
  const pageKey='group:'+t.id+':'+Boolean($('search').value.trim());
  const view=pageRows(pageKey,bs,GROUP_PAGE_SIZE);
  const collapsed=node.classList.contains('desk-group-collapsed');
  if(!collapsed)for(const b of view.rows)body.append(bookmarkNode(b,t.ref));
  if(!bs.length)body.append(el('small','没有匹配的书签'));
  if(desktopEditing){
   body.addEventListener('dragover',e=>{if(desktopDrag?.type==='bookmark'){e.preventDefault();e.stopPropagation();}});
   body.addEventListener('drop',e=>{if(desktopDrag?.type==='bookmark'){e.preventDefault();e.stopPropagation();const id=desktopDrag.id;desktopDrag=null;moveBookmark(id,'',t.ref);}});
  }
  body.hidden=collapsed;node.append(body);
  if(!collapsed)appendPager(node,pageKey,bs.length,view,renderDesktop);
 }else if(t.kind==='bookmark'){
  const b=rowsByID.get(t.ref);if(b)node.append(bookmarkNode(b,categoryOf(b)));
 }
 return node;
}
function tickDesktop(){
 const now=new Date();
 for(const n of grid.querySelectorAll('.desk-clock'))n.textContent=now.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
 for(const n of grid.querySelectorAll('.desk-date'))n.textContent=now.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
}
let deskSearchTimer=null, lastDeskQuery='';
function renderOverflow(rows,tiles,q){
 const shelf=$('desktop-overflow');
 shelf.replaceChildren();shelf.hidden=true;
 if(desktopEditing)return;
 const represented=new Set(tiles.filter(t=>t.kind==='group'&&(!t.hidden||!q&&!activeGroup)).map(t=>t.ref));
 const independent=new Set(tiles.filter(t=>t.kind==='bookmark'&&!t.hidden).map(t=>t.ref));
 const extra=rows.filter(b=>!represented.has(categoryOf(b))&&!independent.has(b.id));
 if(!extra.length)return;
 shelf.hidden=false;
 shelf.append(el('h2',activeGroup||'其他书签'));
 const body=el('div','','desk-apps overflow-apps');
 const view=pageRows('overflow',extra,GROUP_PAGE_SIZE);
 for(const b of view.rows)body.append(bookmarkNode(b,categoryOf(b)));
 shelf.append(body);appendPager(shelf,'overflow',extra.length,view,renderDesktop);
}
function refreshBookmarkStatus(b){
 for(const node of dashboard.querySelectorAll('[data-bookmark="'+b.id+'"]')){
  const launch=node.querySelector('.desk-launch'),dot=node.querySelector('.desktop-dot'),r=results.get(b.id);
  if(launch){launch.title=b.name+' · '+status(b);launch.setAttribute('aria-label',launch.title);}
  if(dot){dot.className='desktop-dot '+(r?.state==='reachable'?'good':r&&r.state!=='checking'?'bad':'');dot.title=status(b);}
 }
}
function renderDesktop(){
 if(!desktopReady||!bookmarksLoaded||gesture)return;
 clearTimeout(deskSearchTimer);
 reconcileDesktop();themeDesktop();
 dashboard.classList.toggle('desk-editing',desktopEditing);
 $('desktop-editbar').hidden=!desktopEditing||dashboard.hidden;
 $('quick-actions').hidden=desktopEditing;
 $('desktop-edit').hidden=desktopEditing;$('desktop-done').hidden=!desktopEditing;$('desktop-cancel').hidden=!desktopEditing;$('desktop-add').hidden=!desktopEditing;
 $('desktop-settings').disabled=desktopSaving||desktopReadOnly;$('desktop-edit').disabled=desktopReadOnly;$('desktop-done').disabled=desktopSaving;$('desktop-cancel').disabled=desktopSaving;
 const libraryVisible = preferLibrary && !desktopEditing;
 dashboard.classList.toggle('library-mode',libraryVisible);
 $('library').hidden = !libraryVisible;
 $('view-switch').textContent = libraryVisible ? '自由桌面' : '书签库';
 if (libraryVisible) {
   grid.replaceChildren();
   $('desktop-overflow').replaceChildren();
   renderLibrary();
   return;
 }
 $('library-items').replaceChildren();
 renderGroups();
 const q=$('search').value.trim().toLowerCase();
 if(q!==lastDeskQuery){lastDeskQuery=q;for(const key of pageStates.keys())if(key.startsWith('group:')||key==='overflow')pageStates.delete(key);}
 const rows=orderedBookmarks(items.filter(b=>!activeGroup||desktopEditing||q||categoryOf(b)===activeGroup).filter(b=>[b.name,b.url,b.category].some(x=>x.toLowerCase().includes(q))));
 const rowsByGroup=new Map(),rowsByID=new Map();
 for(const b of rows){const g=categoryOf(b);if(!rowsByGroup.has(g))rowsByGroup.set(g,[]);rowsByGroup.get(g).push(b);rowsByID.set(b.id,b);}
 const focused=grid.querySelector('.desk-search input:focus'),selection=focused?[focused.selectionStart,focused.selectionEnd]:null;
 const animate = motionEnabled && !matchMedia('(prefers-reduced-motion: reduce)').matches;
 const previous = new Map();
 if (animate && (desktopEditing || activeGroup !== grid.dataset.group)) {
   for (const node of grid.querySelectorAll('[data-bookmark]')) previous.set(node.dataset.bookmark,node.getBoundingClientRect());
 }
 grid.dataset.group = activeGroup;
 grid.replaceChildren();
 const tiles=desktop.tiles.filter(t=>!t.hidden).sort((a,b)=>a.y-b.y||a.x-b.x);
 for(const t of tiles){if(!desktopEditing&&(q||activeGroup)&&((t.kind==='group'&&!rowsByGroup.has(t.ref))||(t.kind==='bookmark'&&!rowsByID.has(t.ref))))continue;const node=renderTile(t,rowsByGroup,rowsByID);grid.append(node);bindTile(node,t);}
 renderOverflow(rows,desktop.tiles,q);
 if(q && !rows.length && !desktopEditing) grid.append(el('p','没有匹配的书签，按回车打开网址','no-results'));
 if(!items.length)grid.append(button('＋ 添加第一个书签','添加书签',()=>edit(),'desk-empty'));
 if(selection){const input=grid.querySelector('.desk-search input');if(input){input.focus();input.setSelectionRange(...selection);}}
 tickDesktop();
 if (previous.size) {
   for (const node of grid.querySelectorAll('[data-bookmark]')) {
     const old = previous.get(node.dataset.bookmark);
     const rect = node.getBoundingClientRect();
     if (!old) node.animate([{opacity:0},{opacity:1}],180);
     else if (old.left !== rect.left || old.top !== rect.top) {
       node.animate([{transform:'translate('+(old.left-rect.left)+'px,'+(old.top-rect.top)+'px)'},{transform:'none'}],{duration:210,easing:'ease-out'});
     }
   }
 }
}
function renderSidebarOnly(){clearTimeout(deskSearchTimer);deskSearchTimer=setTimeout(render,150);}
function beginDesktop(){
 if(!desktopReady||!bookmarksLoaded||desktopSaving||desktopReadOnly)return;
 if(!desktopEditing){closeCommand();savedDesktop=cloneDesktop(desktop);savedLocalAppearance={motionEnabled,centeredDesktop};desktopEditing=true;renderDesktop();}
}
async function saveDesktop(){
 if(!desktopEditing||desktopSaving)return;
 desktopSaving=true;renderDesktop();
 try{desktop=await api('desktop','PUT',desktop);desktopEditing=false;savedDesktop=null;savedLocalAppearance=null;try{localStorage.setItem('webdock-motion',motionEnabled?'1':'0');localStorage.setItem('webdock-centered',centeredDesktop?'1':'0');}catch{}note('桌面布局已保存');}
 catch(e){note('保存桌面失败：'+e.message);}
 finally{desktopSaving=false;render();}
}
function cancelDesktop(){
 if(desktopSaving)return;
 if(savedDesktop)desktop=savedDesktop;
 if(savedLocalAppearance){({motionEnabled,centeredDesktop}=savedLocalAppearance);applyLocalAppearance();}
 savedDesktop=null;savedLocalAppearance=null;desktopEditing=false;render();
}
let tileEditing = null;
let gesture = null;
const minWidth = 148;
const minHeight = 96;
const clamp = (n,low,high) => Math.max(low,Math.min(high,Math.round(n)));

function tileBox(node) {
  const rect = node.getBoundingClientRect();
  const origin = dashboard.getBoundingClientRect();
  return {
    left: Math.round(rect.left-origin.left+dashboard.scrollLeft),
    top: Math.round(rect.top-origin.top+dashboard.scrollTop),
    width: Math.round(rect.width),
    height: Math.round(rect.height)
  };
}
function constrainBox(box) {
  const width = clamp(box.width,Math.min(minWidth,dashboard.clientWidth),dashboard.clientWidth);
  return {
    width,
    height: clamp(box.height,minHeight,32768),
    left: clamp(box.left,0,dashboard.clientWidth-width),
    top: clamp(box.top,0,100000)
  };
}
function positionTile(node,box) {
  node.classList.add('floating-tile');
  for (const [key,value] of Object.entries(constrainBox(box))) node.style[key] = value+'px';
}
function bindTile(node,t) {
  node.dataset.tileId = t.id;
  if (t.box) positionTile(node,t.box);
  if (!desktopEditing) return;
  for (const edge of ['n','e','s','w','nw','ne','sw','se']) {
    const handle = el('span','','size-handle');
    handle.dataset.edge = edge;
    node.append(handle);
  }
  node.addEventListener('pointerdown',event=>{
    if (gesture || desktopSaving || event.button !== 0 || !event.isPrimary) return;
    if (event.target.closest('input,button:not(.tile-handle),.desk-bookmark,a,select')) return;
    const start = tileBox(node);
    const edge = event.target.dataset.edge || '';
    const id = event.pointerId;
    event.preventDefault();
    node.setPointerCapture(id);
    const x = event.clientX, y = event.clientY + dashboard.scrollTop;
    let next = null;
    function move(e) {
      if (e.pointerId !== id) return;
      const dx = e.clientX-x, dy = e.clientY+dashboard.scrollTop-y;
      if (!next && Math.hypot(dx,dy)<3) return;
      const right = start.left+start.width, bottom = start.top+start.height;
      const box = {...start};
      if (!edge) {
        box.left += dx;
        box.top += dy;
      }
      if (edge.includes('w')) {
        box.left = clamp(start.left+dx,0,right-minWidth);
        box.width = right-box.left;
      }
      if (edge.includes('n')) {
        box.top = clamp(start.top+dy,0,bottom-minHeight);
        box.height = bottom-box.top;
      }
      if (edge.includes('e')) box.width = Math.min(start.width+dx,dashboard.clientWidth-start.left);
      if (edge.includes('s')) box.height += dy;
      next = constrainBox(box);
      node.classList.add('moving-tile');
      positionTile(node,next);
    }
    function finish(commit) {
      node.removeEventListener('pointermove',move);
      node.removeEventListener('pointerup',up);
      node.removeEventListener('lostpointercapture',cancel);
      document.removeEventListener('keydown',escape);
      gesture = null;
      if (node.hasPointerCapture(id)) node.releasePointerCapture(id);
      if (next && commit) t.box = next;
      if (next) renderDesktop();
    }
    function escape(e) { if (e.key === 'Escape') finish(false); }
    function up(e) { if (e.pointerId === id) finish(true); }
    function cancel(e) { if (e.pointerId === id) finish(false); }
    gesture = finish;
    node.addEventListener('pointermove',move);
    node.addEventListener('pointerup',up);
    node.addEventListener('lostpointercapture',cancel);
    document.addEventListener('keydown',escape);
  });
}
function openTileOptions(t) {
  tileEditing = t;
  const node = Array.from(grid.children).find(n=>n.dataset.tileId===t.id);
  const box = tileBox(node);
  $('tile-name').textContent = tileTitle(t);
  $('tile-x').value = box.left;
  $('tile-y').value = box.top;
  $('tile-w').value = box.width;
  $('tile-h').value = box.height;
  $('tile-dialog').showModal();
}
$('tile-form').onsubmit = e=>{
  e.preventDefault();
  tileEditing.box = constrainBox({
    left: $('tile-x').valueAsNumber, top: $('tile-y').valueAsNumber,
    width: $('tile-w').valueAsNumber, height: $('tile-h').valueAsNumber
  });
  $('tile-dialog').close();
  renderDesktop();
};
$('tile-reset').onclick = ()=>{
  delete tileEditing.box;
  $('tile-dialog').close();
  renderDesktop();
};
$('tile-close').onclick = ()=>$('tile-dialog').close();
new ResizeObserver(()=>{
  if (!dashboard.clientWidth || gesture) return;
  for (const node of grid.querySelectorAll('.floating-tile')) {
    const tile = desktop.tiles.find(t=>t.id===node.dataset.tileId);
    if (tile?.box) positionTile(node,tile.box);
  }
}).observe(dashboard);
function openAddTile(){
 const select=$('component-select');select.replaceChildren();
 for(const t of desktop.tiles.filter(t=>t.hidden)){const o=el('option',tileTitle(t));o.value='hidden:'+t.id;select.append(o);}
 const groupTiles=new Set(desktop.tiles.filter(t=>t.kind==='group').map(t=>t.ref));
 const bookmarkTiles=new Set(desktop.tiles.filter(t=>t.kind==='bookmark').map(t=>t.ref));
 if(desktop.tiles.length<MAX_DESKTOP_TILES){
  for(const g of new Set(items.map(categoryOf)))if(!groupTiles.has(g)){const o=el('option','分组 · '+g);o.value='group:'+g;select.append(o);}
  for(const b of orderedBookmarks(items))if(!bookmarkTiles.has(b.id)){const o=el('option','独立书签 · '+b.name);o.value='bookmark:'+b.id;select.append(o);}
 }
 if(!select.options.length){note('所有组件已显示');return;}$('component-dialog').showModal();
}
$('component-form').onsubmit=e=>{
 e.preventDefault();const value=$('component-select').value,at=value.indexOf(':'),kind=value.slice(0,at),id=value.slice(at+1);
 try{
  if(kind==='hidden'){const t=desktop.tiles.find(t=>t.id===id);if(t){t.hidden=false;placeTile(t,t.x,t.y);}}
  else if(kind==='bookmark')addTile('bookmark',id,1,1);
  else if(kind==='group')addTile('group',id,3,2);
  $('component-dialog').close();renderDesktop();
 }catch(err){showError(err.message);}
};
$('component-close').onclick=()=>$('component-dialog').close();
function readLocalImage(file,max){
 return new Promise((resolve,reject)=>{
  if(!file){resolve('');return;}
  if(!['image/png','image/jpeg'].includes(file.type)||file.size>max){reject(Error('请选择规定大小内的 PNG/JPEG 图片'));return;}
  const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(Error('读取图片失败'));r.readAsDataURL(file);
 });
}
function imageURL(value){if(!value)return '';if(value.startsWith('data:image/'))return value;const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)throw Error('网络图片须使用 HTTPS 且不含凭据');return u.href;}
const settingKeys=['background','color','blur','shade','opacity','radius','iconSize','gap','labels','dots','favicons'];
let settingWallpaper='';
function openSettings(){
 if (!desktopReady || desktopSaving || desktopReadOnly) return;
 standaloneSettings = !desktopEditing;
 beginDesktop();
 if (!desktopEditing) return;
 closeCommand();
 selectSection(0);
 for(const k of settingKeys){const input=$('pref-'+k);if(input.type==='checkbox')input.checked=desktop[k];else input.value=desktop[k];}
 $('pref-motion').checked=motionEnabled;$('pref-centered').checked=centeredDesktop;
 settingWallpaper=desktop.wallpaper;syncSettingRanges();
 $('pref-wallpaper').value=settingWallpaper.startsWith('data:')?'':settingWallpaper;$('pref-file').value='';
 $('pref-file-info').textContent=settingWallpaper.startsWith('data:')?'已保存本地图片':'支持 PNG/JPEG，最大 2 MB';
 $('settings-form').querySelector('button.primary').textContent=standaloneSettings?'保存设置':'应用到布局';
 $('settings-dialog').showModal();
}
$('pref-file').onchange=async()=>{try{settingWallpaper=await readLocalImage($('pref-file').files[0],2<<20);$('pref-wallpaper').value='';$('pref-background').value='image';$('pref-file-info').textContent='已选择本地壁纸';previewSettings();}catch(e){showError(e.message);}};
$('settings-form').onsubmit=e=>{
 e.preventDefault();try{
 const next=cloneDesktop(desktop);
 for(const k of settingKeys){const input=$('pref-'+k);next[k]=input.type==='checkbox'?input.checked:input.type==='range'?Number(input.value):input.value;}
 next.faviconMode=next.favicons?'auto':'off';
 const remote=$('pref-wallpaper').value.trim();next.wallpaper=remote?imageURL(remote):settingWallpaper.startsWith('data:')?settingWallpaper:'';
 if(next.background==='image'&&!next.wallpaper)throw Error('请选择壁纸或输入 HTTPS 图片网址');
 desktop=next;motionEnabled=$('pref-motion').checked;centeredDesktop=$('pref-centered').checked;applyLocalAppearance();$('settings-dialog').close('apply');
 if (standaloneSettings) saveDesktop(); else renderDesktop();
 }catch(err){showError(err.message);}
};
$('settings-close').onclick=()=>$('settings-dialog').close('cancel');
$('settings-reset').onclick=()=>{const d=desktopDefaults();for(const k of settingKeys){const input=$('pref-'+k);if(input.type==='checkbox')input.checked=d[k];else input.value=d[k];}$('pref-motion').checked=true;$('pref-centered').checked=false;syncSettingRanges();settingWallpaper='';$('pref-wallpaper').value='';$('pref-file').value='';$('pref-file-info').textContent='已恢复默认外观';};
let iconImage='';
function openBookmarkOptions(b){
 iconEditing=b;const p=desktop.icons[b.id]||{};iconImage=p.image||'';
 $('bookmark-option-title').textContent=b.name;$('bookmark-option-status').textContent=status(b);
 $('bookmark-icon-url').value=iconImage.startsWith('data:')?'':iconImage;$('bookmark-icon-file').value='';$('bookmark-option-dialog').showModal();
}
$('bookmark-icon-file').onchange=async()=>{try{iconImage=await readLocalImage($('bookmark-icon-file').files[0],128<<10);$('bookmark-icon-url').value='';}catch(e){showError(e.message);}};
$('bookmark-icon-clear').onclick=()=>{iconImage='';$('bookmark-icon-url').value='';$('bookmark-icon-file').value='';};
$('bookmark-option-form').onsubmit=async e=>{
 e.preventDefault();if(!iconEditing||!desktopReady||!bookmarksLoaded)return;
 if(desktopReadOnly){showError('桌面配置未成功读取，请刷新页面后再保存');return;}
 try{const raw=$('bookmark-icon-url').value.trim(),p={image:raw?imageURL(raw):iconImage.startsWith('data:')?iconImage:'',open:'tab'};
 if(desktopEditing){desktop.icons[iconEditing.id]=p;}
 else{const next=cloneDesktop(desktop);next.icons[iconEditing.id]=p;desktop=await api('desktop','PUT',next);}
 $('bookmark-option-dialog').close();render();
 }catch(err){showError('保存图标失败：'+err.message);}
};
$('bookmark-option-close').onclick=()=>$('bookmark-option-dialog').close();
$('bookmark-option-edit').onclick=()=>{$('bookmark-option-dialog').close();if(iconEditing)edit(iconEditing);};
$('bookmark-option-check').onclick=()=>{$('bookmark-option-dialog').close();if(iconEditing)check(iconEditing);};
$('bookmark-option-delete').onclick=()=>{$('bookmark-option-dialog').close();if(iconEditing)remove(iconEditing);};
$('desktop-edit').onclick=beginDesktop;$('desktop-done').onclick=saveDesktop;$('desktop-cancel').onclick=cancelDesktop;$('desktop-add').onclick=openAddTile;$('desktop-settings').onclick=openSettings;
$('desktop-new').onclick=()=>{closeCommand();edit();};
$('edit-appearance').onclick=openSettings;
$('desktop-wallpaper').onerror=()=>{$('desktop-wallpaper').hidden=true;note('壁纸加载失败，已显示备用背景');};
setInterval(tickDesktop,15000);
(async()=>{try{desktop=await api('desktop');await initialBookmarks;desktopReady=true;render();}catch(e){note('无法读取桌面配置：'+e.message);desktopReady=true;desktopReadOnly=true;desktop=desktopDefaults();await initialBookmarks;render();$('desktop-edit').disabled=true;$('desktop-settings').disabled=true;}})();

function syncSettingRanges(){for(const o of document.querySelectorAll('output[data-for]')){const input=$(o.dataset.for);o.value=input.value;}}
for(const input of $('settings-dialog').querySelectorAll('input[type=range]'))input.addEventListener('input',syncSettingRanges);

let standaloneSettings = false;
let activeGroup = '';
const settings = $('settings-dialog');
const fields = Array.from($('settings-form').children).filter(node => node.matches('label,.desk-range-grid,.desk-switches'));
function selectSection(index) {
  fields.forEach((field,i) => field.hidden = (i < 4 ? 0 : i === 4 ? 1 : 2) !== index);
  Array.from($('setting-tabs').children).forEach((tab,i) => tab.setAttribute('aria-pressed',String(i===index)));
}
['背景','布局','显示'].forEach((name,i) => {
  $('setting-tabs').append(button(name,name,()=>selectSection(i)));
});
settings.addEventListener('cancel', e => {
  e.preventDefault();
  settings.close('cancel');
});
settings.addEventListener('close', () => {
  if (settings.returnValue === 'apply') return;
  if (standaloneSettings) cancelDesktop();
  else themeDesktop();
});
function previewSettings() {
  const draft = {...desktop};
  for (const key of settingKeys) {
    const input = $('pref-'+key);
    draft[key] = input.type === 'checkbox' ? input.checked : input.value;
  }
  const url = $('pref-wallpaper').value.trim();
  draft.wallpaper = url ? (/^https:\/\//i.test(url) ? url : '') : settingWallpaper;
  themeDesktop(draft);
}
settings.addEventListener('input', e => {
  if (!e.target.matches('[type=url],[type=file]')) previewSettings();
});
$('pref-wallpaper').addEventListener('change',previewSettings);
$('settings-reset').addEventListener('click',previewSettings);

function renderGroups() {
  const groups = [...new Set(items.map(categoryOf))];
  const nav = $('groups');
  if (!groups.includes(activeGroup)) activeGroup = '';
  nav.hidden = desktopEditing || groups.length < 2 || !!$('search').value.trim();
  dashboard.classList.toggle('filtered',!desktopEditing && !!(activeGroup || $('search').value.trim()));
  if (nav.hidden) { if (groups.length < 2) activeGroup=''; return; }
  nav.replaceChildren();
  if(groups.length>60){
   const select=document.createElement('select');select.setAttribute('aria-label','筛选书签分类');
   for(const group of ['',...groups]){const option=el('option',group||'全部');option.value=group;select.append(option);}
   select.value=activeGroup;select.onchange=()=>{activeGroup=select.value;pageStates.set('overflow',0);renderDesktop();};nav.append(select);return;
  }
  for (const group of ['',...groups]) {
    const tab = button(group || '全部',group || '全部书签',()=>{
      activeGroup = group;pageStates.set('overflow',0);
      renderDesktop();
    });
    tab.textContent = group || '全部';
    tab.setAttribute('aria-pressed',String(activeGroup === group));
    nav.append(tab);
  }
}

function bookmarkActions(b, anchor, event) {
  const menu = $('shortcuts');
  if (menu.open) return;
  if (desktopEditing) return openBookmarkOptions(b);
  $('shortcut-name').textContent = b.name;
  const list = $('shortcut-list');
  list.replaceChildren();
  const actions = [
    ['↗','新标签页打开',()=>open(b.url)],
    ['copy','复制网址',async()=>{
      try { await navigator.clipboard.writeText(b.url); note('已复制网址'); }
      catch { edit(b); $('url').select(); }
    }],
    ['edit','编辑书签',()=>edit(b)],
    ['▦','移动到分类',()=>{edit(b);$('category').select();}],
    ['⚙','自定义图标',()=>openBookmarkOptions(b)],
    ['◉','检测连接',()=>startScan([b])],
    ['trash','删除书签',()=>remove(b)]
  ];
  for (const [icon,label,run] of actions) {
    const action = button(label,label,()=>{menu.close();run();});
    paintAction(action,label,icon);
    list.append(action);
  }
  const rect = anchor.getBoundingClientRect();
  menu.showModal();
  menu.style.left = Math.max(8,Math.min(event?.clientX || rect.left,innerWidth-menu.offsetWidth-8))+'px';
  menu.style.top = Math.max(8,Math.min(event?.clientY || rect.bottom,innerHeight-menu.offsetHeight-8))+'px';
}
$('shortcuts').addEventListener('click', e=>{
  const rect = e.currentTarget.getBoundingClientRect();
  if (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) e.currentTarget.close();
});

let preferLibrary = true;
let compactLibrary = false;
let selectedFolder = '';
let lookupTimer;
try {
  preferLibrary = localStorage.getItem('webdock-view') !== 'desktop';
  compactLibrary = localStorage.getItem('webdock-density') === 'list';
} catch {}
function rememberView() {
  try {
    localStorage.setItem('webdock-view', preferLibrary ? 'library' : 'desktop');
    localStorage.setItem('webdock-density', compactLibrary ? 'list' : 'cards');
  } catch {}
}
$('view-switch').onclick = () => {
  preferLibrary = !preferLibrary;
  rememberView();
  dashboard.scrollTop = 0;
  renderDesktop();
};
$('library-import').onclick = () => $('import-edge').click();
$('library-add').onclick = () => {
  edit();
  if (selectedFolder && selectedFolder !== '未分类') $('category').value = selectedFolder;
};
$('density').onclick = () => {
  compactLibrary = !compactLibrary;
  rememberView();
  updateDensity();
};
function updateDensity() {
  $('library-items').classList.toggle('compact',compactLibrary);
  paintAction($('density'),'',compactLibrary ? '▦' : 'lines');
  $('density').setAttribute('aria-pressed',String(compactLibrary));
}
paintAction($('library-add'),'添加书签','＋');
paintAction($('library-import'),'导入收藏夹','download');
paintAction($('search-glyph'),'','⌕');
paintAction($('go-library'),'','↵');
$('library-search').onsubmit = event => {
  event.preventDefault();
  runCommand($('lookup').value.trim());
};
$('lookup').oninput = () => {
  clearTimeout(lookupTimer);
  pageStates.set('library',0);
  lookupTimer = setTimeout(()=>{
    if (!$('library').hidden) renderLibrary();
  },120);
};
$('filter-folders').oninput = renderFolders;
function renderFolders() {
  const counts = new Map();
  for (const item of items) {
    const key = categoryOf(item);
    counts.set(key,(counts.get(key)||0)+1);
  }
  if (!counts.has(selectedFolder)) selectedFolder = '';
  const filter = $('filter-folders').value.trim().toLowerCase();
  const nav = $('folder-list');
  const entries = [...counts.keys()].filter(key=>key.toLowerCase().includes(filter));
  const fragment = document.createDocumentFragment();
  function addFolder(key) {
    const name = key || '所有书签';
    const tab = button('',name,()=>{
      selectedFolder = key;
      $('lookup').value = '';
      pageStates.set('library',0);
      renderLibrary();
      dashboard.scrollTop = 0;
      $('folder-list').querySelector('[aria-current=true]')?.focus({preventScroll:true});
    });
    paintAction(tab,'',key ? 'folder' : '▦');
    tab.append(el('span',name),el('small',String(key ? counts.get(key) : items.length)));
    tab.setAttribute('aria-current',String(selectedFolder===key && !$('lookup').value.trim()));
    fragment.append(tab);
  }
  addFolder('');
  let limit = 80;
  function more() {
    const start = limit-80;
    for (const key of entries.slice(start,limit)) addFolder(key);
    if (entries.length > limit) {
      const next = button('更多分类','更多分类',()=>{
        next.remove();
        limit += 80;
        more();
      });
      fragment.append(next);
    }
    nav.append(fragment);
  }
  const offset = nav.scrollTop;
  const horizontal = nav.scrollLeft;
  nav.replaceChildren();
  if (entries.indexOf(selectedFolder) >= 80) {
    entries.splice(entries.indexOf(selectedFolder),1);
    entries.unshift(selectedFolder);
  }
  more();
  nav.scrollTop = offset;
  nav.scrollLeft = horizontal;
}
function renderLibrary() {
  renderFolders();
  updateDensity();
  const query = $('lookup').value.trim().toLowerCase();
  const matching = orderedBookmarks(items.filter(b => query
    ? [b.name,b.url,b.category].some(value=>value.toLowerCase().includes(query))
    : !selectedFolder || categoryOf(b)===selectedFolder));
  $('folder-title').textContent = query ? '搜索结果' : selectedFolder || '所有书签';
  $('folder-count').textContent = String(matching.length);
  const view = pageRows('library',matching,36);
  const list = $('library-items');
  list.replaceChildren();
  for (const b of view.rows) {
    const card = bookmarkNode(b,categoryOf(b));
    const launch = card.querySelector('.desk-launch');
    launch.querySelector('.desk-label')?.remove();
    const detail = el('span','','link-info');
    let host = b.url;
    try {host = new URL(b.url).host;} catch {}
    detail.append(el('strong',b.name),el('small',host));
    if (!selectedFolder || query) detail.append(el('span',categoryOf(b),'link-folder'));
    launch.append(detail);
    list.append(card);
  }
  if (!matching.length) {
    const empty = el('div','','library-empty');
    empty.append(el('h2',query ? '没有匹配的书签' : '添加第一个书签'));
    if (query) empty.append(button('清除搜索','清除搜索',()=>{
      $('lookup').value='';
      renderLibrary();
    }));
    else empty.append(button('导入 Edge 收藏夹','导入 Edge 收藏夹',()=>$('import-edge').click()));
    list.append(empty);
  }
  const pager = $('library-pager');
  pager.replaceChildren();
  appendPager(pager,'library',matching.length,view,()=>{
    renderLibrary();
    dashboard.scrollTop=0;
  });
}
