'use strict';
// Desktop configuration is separate from bookmark data. No external grid library.
const desktopDefaults=()=>({schema:1,background:'mist',wallpaper:'',color:'#243c4d',blur:0,shade:20,opacity:74,radius:22,iconSize:52,gap:16,labels:true,dots:true,favicons:true,faviconMode:'auto',tiles:[],order:[],icons:{}});
let desktop=desktopDefaults(),desktopReady=false,desktopSaving=false,desktopReadOnly=false,iconEditing=null;
const cloneDesktop=x=>JSON.parse(JSON.stringify(x));
const dashboard=$('dashboard');
function categoryOf(b){return b.category||'未分类';}
function orderedBookmarks(rows){
 const ranks=new Map(desktop.order.map((id,i)=>[id,i]));
 return [...rows].sort((a,b)=>(ranks.get(a.id)??1e6)-(ranks.get(b.id)??1e6));
}
function reconcileDesktop(){
 const ids=new Set(items.map(b=>b.id));
 desktop.order=desktop.order.filter(id=>ids.has(id));
 const ordered=new Set(desktop.order);
 for(const b of items)if(!ordered.has(b.id)){desktop.order.push(b.id);ordered.add(b.id);}
 // Legacy layout tiles are no longer used by the bookmark library.
 desktop.tiles=[];
 if(!desktop.faviconMode){desktop.faviconMode='auto';desktop.favicons=true;}
 for(const id of Object.keys(desktop.icons))if(!ids.has(id))delete desktop.icons[id];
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
 launchSite(b.url);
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
function bookmarkNode(b){
 const node=el('div','','desk-bookmark');
 const btn=button('',b.name+' · '+status(b),()=>activateBookmark(b),'desk-launch');
 btn.append(bookmarkIcon(b));
 node.dataset.bookmark = b.id;
 node.append(btn);
 const menu=button('⋯','书签选项：'+b.name,e=>bookmarkActions(b,e.currentTarget),'desk-more');
 node.append(menu);
 node.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();bookmarkActions(b,btn,e);});
 let hold;
 const release = () => clearTimeout(hold);
 btn.addEventListener('pointerdown', e => {
   if (e.pointerType !== 'touch') return;
   hold = setTimeout(() => bookmarkActions(b,btn,e), 520);
 });
 for (const event of ['pointermove','pointerup','pointercancel','contextmenu']) btn.addEventListener(event,release);

 return node;
}
function refreshBookmarkStatus(b){
 for(const node of dashboard.querySelectorAll('[data-bookmark="'+b.id+'"]')){
  const launch=node.querySelector('.desk-launch'),dot=node.querySelector('.desktop-dot'),r=results.get(b.id);
  if(launch){launch.title=b.name+' · '+status(b);launch.setAttribute('aria-label',launch.title);}
  if(dot){dot.className='desktop-dot '+(r?.state==='reachable'?'good':r&&r.state!=='checking'?'bad':'');dot.title=status(b);}
 }
}
function renderDesktop(){
 if(!desktopReady||!bookmarksLoaded)return;
 reconcileDesktop();themeDesktop();
 $('fast-settings').disabled=desktopSaving;
 renderLibrary();
}
function readLocalImage(file,max){
 return new Promise((resolve,reject)=>{
  if(!file){resolve('');return;}
  if(!['image/png','image/jpeg'].includes(file.type)||file.size>max){reject(Error('请选择规定大小内的 PNG/JPEG 图片'));return;}
  const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(Error('读取图片失败'));r.readAsDataURL(file);
 });
}
function imageURL(value){if(!value)return '';if(value.startsWith('data:image/'))return value;const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)throw Error('网络图片须使用 HTTPS 且不含凭据');return u.href;}
const settingKeys=['background','color','blur','shade','opacity','radius','iconSize','gap','dots','favicons'];
let settingWallpaper='';
function openSettings(){
 if (!desktopReady || desktopSaving) return;
 $('settings-form').querySelector('button.primary').disabled=desktopReadOnly;
 selectSection(0);
 for(const k of settingKeys){const input=$('pref-'+k);if(input.type==='checkbox')input.checked=desktop[k];else input.value=desktop[k];}
 $('pref-motion').checked=motionEnabled;
 settingWallpaper=desktop.wallpaper;syncSettingRanges();
 $('pref-wallpaper').value=settingWallpaper.startsWith('data:')?'':settingWallpaper;$('pref-file').value='';
 $('pref-file-info').textContent=settingWallpaper.startsWith('data:')?'已保存本地图片':'支持 PNG/JPEG，最大 2 MB';
 $('settings-dialog').showModal();
}
$('pref-file').onchange=async()=>{try{settingWallpaper=await readLocalImage($('pref-file').files[0],2<<20);$('pref-wallpaper').value='';$('pref-background').value='image';$('pref-file-info').textContent='已选择本地壁纸';previewSettings();}catch(e){showError(e.message);}};
$('settings-form').onsubmit=async e=>{
 e.preventDefault();if(desktopSaving||desktopReadOnly)return;
 desktopSaving=true;const save=$('settings-form').querySelector('button.primary');save.disabled=true;
 try{
 const next=cloneDesktop(desktop);
 for(const k of settingKeys){const input=$('pref-'+k);next[k]=input.type==='checkbox'?input.checked:input.type==='range'?Number(input.value):input.value;}
 next.faviconMode=next.favicons?'auto':'off';
 const remote=$('pref-wallpaper').value.trim();next.wallpaper=remote?imageURL(remote):settingWallpaper.startsWith('data:')?settingWallpaper:'';
 if(next.background==='image'&&!next.wallpaper)throw Error('请选择壁纸或输入 HTTPS 图片网址');
 desktop=await api('desktop','PUT',next);motionEnabled=$('pref-motion').checked;try{localStorage.setItem('webdock-motion',motionEnabled?'1':'0');}catch{}applyLocalAppearance();$('settings-dialog').close('apply');note('设置已保存');
 }catch(err){showError(err.message);}finally{desktopSaving=false;save.disabled=false;renderDesktop();}
};
$('settings-close').onclick=()=>dismissSettings();
$('settings-reset').onclick=()=>{const d=desktopDefaults();for(const k of settingKeys){const input=$('pref-'+k);if(input.type==='checkbox')input.checked=d[k];else input.value=d[k];}$('pref-motion').checked=true;syncSettingRanges();settingWallpaper='';$('pref-wallpaper').value='';$('pref-file').value='';$('pref-file-info').textContent='已恢复默认外观';};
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
 const next=cloneDesktop(desktop);next.icons[iconEditing.id]=p;desktop=await api('desktop','PUT',next);
 $('bookmark-option-dialog').close();render();
 }catch(err){showError('保存图标失败：'+err.message);}
};
$('bookmark-option-close').onclick=()=>$('bookmark-option-dialog').close();
$('bookmark-option-edit').onclick=()=>{$('bookmark-option-dialog').close();if(iconEditing)edit(iconEditing);};
$('bookmark-option-check').onclick=()=>{$('bookmark-option-dialog').close();if(iconEditing)check(iconEditing);};
$('bookmark-option-delete').onclick=()=>{$('bookmark-option-dialog').close();if(iconEditing)remove(iconEditing);};
$('fast-settings').onclick=openSettings;
$('desktop-wallpaper').onerror=()=>{$('desktop-wallpaper').hidden=true;note('壁纸加载失败，已显示备用背景');};
(async()=>{try{desktop=await api('desktop');await initialBookmarks;desktopReady=true;render();}catch(e){note('无法读取桌面配置：'+e.message);desktopReady=true;desktopReadOnly=true;desktop=desktopDefaults();await initialBookmarks;render();}})();

function syncSettingRanges(){for(const o of document.querySelectorAll('output[data-for]')){const input=$(o.dataset.for);o.value=input.value;}}
for(const input of $('settings-dialog').querySelectorAll('input[type=range]'))input.addEventListener('input',syncSettingRanges);

const settings = $('settings-dialog');
const fields = Array.from($('settings-form').children).filter(node => node.matches('label,.desk-range-grid,.desk-switches'));
function selectSection(index) {
  fields.forEach((field,i) => field.hidden = (i < 4 ? 0 : i === 4 ? 1 : 2) !== index);
  Array.from($('setting-tabs').children).forEach((tab,i) => tab.setAttribute('aria-pressed',String(i===index)));
}
['背景','外观','显示'].forEach((name,i) => {
  $('setting-tabs').append(button(name,name,()=>selectSection(i)));
});
// BEGIN SETTINGS DISMISS
function dismissSettings(){
 if(!settings.open||desktopSaving)return;
 settings.close('cancel');
}
function outsideSettings(event){
 if(event.target!==settings)return false;
 const rect=settings.getBoundingClientRect();
 return event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom;
}
let outsidePress=false;
settings.addEventListener('pointerdown',event=>{outsidePress=outsideSettings(event);});
settings.addEventListener('pointercancel',()=>{outsidePress=false;});
settings.addEventListener('click',event=>{
 const dismiss=outsidePress&&outsideSettings(event);outsidePress=false;
 if(dismiss)dismissSettings();
});
settings.addEventListener('cancel',event=>{event.preventDefault();dismissSettings();});
$('settings-dismiss').onclick=dismissSettings;
// END SETTINGS DISMISS
settings.addEventListener('close', () => {
  outsidePress=false;
 if (settings.returnValue === 'apply') return;
  themeDesktop();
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

function bookmarkActions(b, anchor, event) {
  const menu = $('shortcuts');
  if (menu.open) return;
  $('shortcut-name').textContent = b.name;
  const list = $('shortcut-list');
  list.replaceChildren();
  const actions = [
    ['↗','新标签页打开',()=>launchSite(b.url)],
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

let compactLibrary = false;
let selectedFolder = '';
let lookupTimer;
try {
  compactLibrary = localStorage.getItem('webdock-density') === 'list';
} catch {}
function rememberDensity() {
  try {
    localStorage.setItem('webdock-density', compactLibrary ? 'list' : 'cards');
  } catch {}
}
$('library-import').onclick = openImport;
$('library-add').onclick = () => {
  edit();
  if (selectedFolder && selectedFolder !== '未分类') $('category').value = selectedFolder;
};
$('density').onclick = () => {
  compactLibrary = !compactLibrary;
  rememberDensity();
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
  clearTimeout(lookupTimer);submitLibrarySearch($('lookup').value);
};
$('lookup').oninput = () => {
  clearTimeout(lookupTimer);
  pageStates.set('library',0);
  lookupTimer = setTimeout(()=>{
    renderLibrary();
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
    const card = bookmarkNode(b);
    const launch = card.querySelector('.desk-launch');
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
    else empty.append(button('导入 Edge 收藏夹','导入 Edge 收藏夹',openImport));
    list.append(empty);
  }
  const pager = $('library-pager');
  pager.replaceChildren();
  appendPager(pager,'library',matching.length,view,()=>{
    renderLibrary();
    dashboard.scrollTop=0;
  });
}
