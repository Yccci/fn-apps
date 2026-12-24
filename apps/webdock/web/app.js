'use strict';
const base='/app/webdock', $=id=>document.getElementById(id);let items=[], results=new Map(), current='', editing='', busy=false;
const collapsedGroups = new Set();
try{const v=JSON.parse(localStorage.getItem('webdock-collapsed-groups')||'[]');if(Array.isArray(v))for(const x of v)if(typeof x==='string')collapsedGroups.add(x);}catch{}
let noticeTimer=null;
function note(s){$('notice').textContent=s;clearTimeout(noticeTimer);if(s)noticeTimer=setTimeout(()=>{$('notice').textContent='';},6500);}
function urlOf(raw){let t=raw.trim();if(!/^[a-z][a-z0-9+.-]*:\/\//i.test(t))t='https://'+t;const u=new URL(t);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('仅支持不含账号密码的 HTTP / HTTPS 地址');return u.href;}
async function api(path,method='GET',data){let opt={method,headers:{'X-WebDock-Request':'1'},credentials:'same-origin'};if(data!==undefined){opt.headers['Content-Type']='application/json';opt.body=JSON.stringify(data);}let r=await fetch(base+'/api/'+path,opt);if(!r.ok){let e;try{e=(await r.json()).error}catch{}throw Error(e||'HTTP '+r.status)}return r.json();}
function button(text,title,fn,cls=''){let b=document.createElement('button');b.type='button';b.textContent=text;b.title=title;b.setAttribute('aria-label',title);b.className=cls;b.onclick=fn;return b;}
function el(tag,text='',cls=''){const x=document.createElement(tag);x.textContent=text;x.className=cls;return x;}
function status(b){let r=results.get(b.id);if(!r)return '尚未检测';if(r.state==='checking')return '检测中…';if(r.state==='reachable'||r.state==='http_error')return `HTTP ${r.code} · ${r.ms}ms · ${r.frame==='restricted'?'存在嵌入策略':'iframe 未确认'}`;return r.state==='blocked'?'策略禁止探测':r.state==='failed'?'连接失败 / 超时':'检测未完成';}
function render(){
 if(typeof renderDesktop==='function')renderDesktop();
 if($('command-dialog').open)renderCommand();
}
let bookmarksLoaded=false;
async function load(){items=await api('bookmarks');bookmarksLoaded=true;render()}
let navHistory=[],navIndex=-1,dockTimer=null,dockMode='auto',motionEnabled=true,centeredDesktop=false;
try{dockMode=localStorage.getItem('webdock-dock-mode')==='always'?'always':'auto';motionEnabled=localStorage.getItem('webdock-motion')!=='0';centeredDesktop=localStorage.getItem('webdock-centered')==='1';}catch{}
function applyLocalAppearance(){
 document.documentElement.classList.toggle('no-motion',!motionEnabled);
 $('dashboard').classList.toggle('desk-centered',centeredDesktop);
 if(current)showDock();
}
function showDock(){
 if(!current)return;
 $('viewer-dock').hidden=false;$('dock-handle').setAttribute('aria-expanded','true');clearTimeout(dockTimer);
 if(dockMode==='auto')dockTimer=setTimeout(hideDock,3000);
}
function hideDock(){
 clearTimeout(dockTimer);
 if(dockMode==='always'||$('viewer-controls').matches(':hover')||$('viewer-controls').contains(document.activeElement))return;
 $('viewer-dock').hidden=true;$('dock-handle').setAttribute('aria-expanded','false');
}
function syncViewer(){
 const viewing=Boolean(current);
 $('dashboard').hidden=viewing;$('viewer').hidden=!viewing;$('viewer-controls').hidden=!viewing;$('quick-actions').hidden=viewing;
 $('back').disabled=navIndex<=0;
 if(viewing)showDock();else{clearTimeout(dockTimer);$('viewer-dock').hidden=true;$('dock-handle').setAttribute('aria-expanded','false');}
}
function open(raw,record=true){
 try{
  if(typeof desktopEditing!=='undefined'&&desktopEditing){note('请先保存或取消桌面布局编辑');return;}
  const u=urlOf(raw);
  if(new URL(u).origin===location.origin)throw Error('安全限制：当前 fnOS 同源地址不能内嵌，请在新标签页打开。');
  if(record&&navHistory[navIndex]!==u){navHistory=navHistory.slice(0,navIndex+1);navHistory.push(u);if(navHistory.length>100)navHistory.shift();navIndex=navHistory.length-1;}
  current=u;closeCommand();
  $('viewer').src=u;syncViewer();
  if(location.protocol==='https:'&&new URL(u).protocol==='http:')note('HTTPS 页面可能阻止 HTTP iframe，可通过悬浮控制器外部打开。');
  else note('网页由浏览器加载；若页面空白，可在悬浮控制器中选择外部打开。');
  render();
 }catch(e){note(e.message);}
}
function home(){
 $('viewer').removeAttribute('src');current='';$('search').value='';closeCommand();syncViewer();note('');render();
}
function previousPage(){if(navIndex>0){navIndex--;open(navHistory[navIndex],false);}else home();}
function closeCommand(){if($('command-dialog').open)$('command-dialog').close();}
function showCommand(){
 if($('command-dialog').open)return;
 $('address').value='';renderCommand();$('command-dialog').showModal();$('address').focus();
}
function renderCommand(){
 const q=$('address').value.trim().toLowerCase(),target=$('command-results');target.replaceChildren();
 let rows=items.filter(b=>[b.name,b.url,b.category].some(x=>x.toLowerCase().includes(q)));
 if(typeof orderedBookmarks==='function')rows=orderedBookmarks(rows);
 for(const b of rows){
  const row=el('div','','command-row'),launch=button('',b.name,()=>{closeCommand();if(typeof activateBookmark==='function')activateBookmark(b);else open(b.url);},'command-bookmark');
  launch.append(el('span',b.name,'command-name'),el('small',(b.category?b.category+' · ':'')+b.url,'command-url'));
  const more=button('⋯','书签选项：'+b.name,()=>{closeCommand();if(typeof openBookmarkOptions==='function')openBookmarkOptions(b);else edit(b);},'command-more');
  row.append(launch,more);target.append(row);
 }
 if(!rows.length)target.append(el('p',q?'没有匹配书签，可输入网址直接打开。':'还没有书签，点击添加书签。','command-empty'));
}
function runCommand(){
 const raw=$('address').value.trim();if(!raw)return;
 const q=raw.toLowerCase(),rows=items.filter(b=>[b.name,b.url,b.category].some(x=>x.toLowerCase().includes(q)));
 const exact=rows.find(b=>b.name.toLowerCase()===q||b.url.toLowerCase()===q);
 if(exact){closeCommand();activateBookmark(exact);return;}
 if(/^https?:\/\//i.test(raw)||(!/\s/.test(raw)&&(/[.:]/.test(raw)||raw==='localhost'))){open(raw);return;}
 if(rows.length===1){closeCommand();activateBookmark(rows[0]);return;}
 renderCommand();
}
function edit(b=null){editing=b?.id||'';$('editTitle').textContent=b?'编辑书签':'新建书签';$('name').value=b?.name||'';$('url').value=b?.url||'';$('category').value=b?.category||'';$('editor').showModal();}
async function remove(b){if(!confirm('删除书签「'+b.name+'」？'))return;try{await api('bookmarks/'+b.id,'DELETE');results.delete(b.id);await load();note('书签已删除')}catch(e){note(e.message)}}
async function check(b){if(results.get(b.id)?.state==='checking')return;results.set(b.id,{state:'checking'});render();try{let r=await api('check','POST',{url:b.url});if(items.find(x=>x.id===b.id)?.url===b.url)results.set(b.id,r);}catch(e){results.set(b.id,{state:'failed'});note('检测失败：'+e.message)}render()}
$('all').onclick=async()=>{if(busy)return;busy=true;$('all').disabled=true;let batch=[...items];for(let i=0;i<batch.length;i++){$('summary').textContent=`检测 ${i+1} / ${batch.length}`;await check(batch[i]);await new Promise(r=>setTimeout(r,320))}$('summary').textContent=`检测完成 · ${batch.length} 条`;$('all').disabled=false;busy=false};
$('editform').onsubmit=async e=>{e.preventDefault();try{let b={name:$('name').value.trim(),url:urlOf($('url').value),category:$('category').value.trim()};await api(editing?'bookmarks/'+editing:'bookmarks',editing?'PUT':'POST',b);results.delete(editing);$('editor').close();await load();note('书签已保存')}catch(e){note(e.message);alert(e.message)}};
$('navigate').onsubmit=e=>{e.preventDefault();runCommand();};
$('command-external').onclick=()=>{try{const raw=$('address').value.trim();if(!raw)return;const u=urlOf(raw);window.open(u,'_blank','noopener,noreferrer');closeCommand();}catch(e){alert(e.message);}};
$('address').oninput=renderCommand;$('home').onclick=home;$('back').onclick=previousPage;$('reload').onclick=()=>{if(current)open(current,false)};
$('external').onclick=()=>{if(current)window.open(current,'_blank','noopener,noreferrer');};
$('save').onclick=()=>{if(current){const u=current;edit();$('url').value=u;$('name').value=new URL(u).hostname;}};
$('cancel').onclick=()=>$('editor').close();
function darkTheme(){return document.documentElement.dataset.theme==='dark'||(!document.documentElement.dataset.theme&&matchMedia('(prefers-color-scheme: dark)').matches);}
function syncThemeButton(){const dark=darkTheme();$('theme').dataset.dark=String(dark);const label=dark?'切换浅色主题':'切换深色主题';$('theme').title=label;$('theme').setAttribute('aria-label',label);}
$('theme').onclick=()=>{document.documentElement.dataset.theme=darkTheme()?'light':'dark';try{localStorage.setItem('webdock-theme',document.documentElement.dataset.theme)}catch{}syncThemeButton();};
try{let t=localStorage.getItem('webdock-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}
syncThemeButton();matchMedia('(prefers-color-scheme: dark)').addEventListener('change',syncThemeButton);
$('quick-open').onclick=showCommand;$('viewer-command').onclick=showCommand;$('command-close').onclick=closeCommand;
$('clear-search').onclick=()=>{$('search').value='';closeCommand();render();};
$('dock-handle').onclick=()=>{if($('viewer-dock').hidden)showDock();else if(dockMode!=='always'){$('viewer-dock').hidden=true;$('dock-handle').setAttribute('aria-expanded','false');}};
$('dock-handle').onpointerenter=e=>{if(e.pointerType==='mouse'||e.pointerType==='pen')showDock();};
$('viewer-controls').onpointerenter=e=>{if(e.pointerType==='mouse'||e.pointerType==='pen')showDock();};$('viewer-controls').onpointerleave=()=>{clearTimeout(dockTimer);if(dockMode==='auto')dockTimer=setTimeout(hideDock,1000);};
$('viewer-controls').addEventListener('focusout',()=>{if(dockMode==='auto'){clearTimeout(dockTimer);dockTimer=setTimeout(hideDock,1500);}});
document.addEventListener('pointermove',e=>{if(current&&e.clientY>=innerHeight-24)showDock();});
$('dashboard').addEventListener('contextmenu',e=>{if(!e.target.closest('button,input,textarea,.desk-tile')&&!(typeof desktopEditing!=='undefined'&&desktopEditing)){e.preventDefault();showCommand();}});
document.addEventListener('keydown',e=>{
 const typing=e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable=true]');
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]:not(#command-dialog)')){e.preventDefault();showCommand();return;}
 if(typing||document.querySelector('dialog[open]'))return;
 if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();const input=$('dashboard').querySelector('.desk-search input');if(!current&&input)input.focus();else showCommand();}
 if(e.altKey&&e.key.toLowerCase()==='h'){e.preventDefault();home();}
 if(e.altKey&&e.key.toLowerCase()==='e'){e.preventDefault();if(!current)$('desktop-edit').click();}
 if(e.altKey&&e.key.toLowerCase()==='r'&&current){e.preventDefault();$('reload').click();}
});
applyLocalAppearance();syncViewer();
const initialBookmarks=load().catch(e=>note('无法读取书签：'+e.message));

let updateTimer=null,updateBusy=false,updateTarget='',updateDeadline=0,pageRuntimeVersion='';
function pollUpdate(delay=900){
 if(updateTimer!==null)clearTimeout(updateTimer);
 updateTimer=setTimeout(()=>requestUpdate('update','GET'),delay);
}
function showUpdate(s){
 if(!pageRuntimeVersion)pageRuntimeVersion=s.current;
 $('update-version').textContent='v'+s.current;
 $('update-current').textContent='当前运行版本 v'+s.current+(s.latest?' / 最新 v'+s.latest:'');
 $('update-arch').textContent=s.arch.toUpperCase();
 const applying=s.state==='applying'||s.installState==='applying';
 const downloading=s.state==='downloading';
 const active=applying||downloading;
 if(active&&!updateTarget){updateTarget=s.installTarget||s.latest;updateDeadline=Date.now()+180000;}
 const finished=Boolean(updateTarget)&&s.installTarget===updateTarget&&['success','failed'].includes(s.installState)&&!active;
 const failedDownload=Boolean(updateTarget)&&s.state==='install_error';
 if(finished||failedDownload){updateTarget='';updateDeadline=0;}
 $('update-dot').hidden=!['available','downloading','applying','install_error'].includes(s.state)&&!applying;
 $('quick-update-dot').hidden=$('update-dot').hidden;
 $('update-message').textContent=(applying||finished||(!active&&s.installState==='failed'&&s.installTarget===s.latest&&s.state!=='install_error'))?s.installMessage||s.message:s.message||(s.state==='checking'?'正在检查 GitHub Release…':'尚未检查更新');
 $('update-notes').textContent=s.notes||'';
 $('update-notes').hidden=!s.notes;
 $('update-hint').hidden=!['available','downloading','applying','install_error'].includes(s.state)&&!applying;
 $('update-check').disabled=s.state==='checking'||active||Boolean(updateTarget);
 $('update-verify').hidden=!(s.canInstall&&['available','install_error'].includes(s.state)&&!active&&!updateTarget);
 $('update-progress').hidden=!active;
 $('update-bar').value=applying?100:s.total?Math.min(100,Math.floor(s.bytes/s.total*100)):0;
 $('update-bytes').textContent=applying?'正在重启并进行健康检查…':(s.bytes/1048576).toFixed(2)+' / '+(s.total/1048576).toFixed(2)+' MB';
 if(updateTimer!==null){clearTimeout(updateTimer);updateTimer=null;}
 if(s.installState==='success'&&s.current===s.installTarget&&s.current!==pageRuntimeVersion&&!active){
  $('update-message').textContent='更新成功，正在刷新页面…';
  setTimeout(()=>location.reload(),700);return;
 }
 if((active||updateTarget)&&Date.now()>=updateDeadline&&updateDeadline>0){
  updateTarget='';updateDeadline=0;$('update-message').textContent='等待更新结果超时，请稍后重新检查。';$('update-check').disabled=false;return;
 }
 if(s.state==='checking'||active||updateTarget)pollUpdate();
}
async function requestUpdate(path,method='POST'){
 if(updateBusy)return;
 updateBusy=true;
 try{showUpdate(await api(path,method));}
 catch(e){
  if(updateTarget&&Date.now()<updateDeadline){$('update-message').textContent='正在等待新版服务重新连接…';pollUpdate(1200);}
  else{updateTarget='';updateDeadline=0;$('update-message').textContent='更新请求失败：'+e.message;$('update-check').disabled=false;$('update-progress').hidden=true;}
 }
 finally{updateBusy=false;}
}
$('update-open').onclick=()=>{closeCommand();$('update-dialog').showModal();requestUpdate('update','GET');};
$('update-close').onclick=()=>$('update-dialog').close();
$('update-check').onclick=()=>requestUpdate('update/check');
$('update-verify').onclick=()=>{
 if(typeof desktopEditing!=='undefined'&&desktopEditing){alert('请先保存或取消桌面布局编辑，再更新软件。');return;}
 if(!confirm('下载并安装新版本？应用将短暂重启，启动失败会自动回滚。'))return;
 updateTarget=$('update-current').textContent.split(' / 最新 v')[1]||'pending';
 updateDeadline=Date.now()+180000;
 $('update-verify').hidden=true;$('update-check').disabled=true;
 requestUpdate('update/install');
};
// Startup check only; polling observes an active task, not new releases.
requestUpdate('update/check');

