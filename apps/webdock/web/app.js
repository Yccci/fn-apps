'use strict';
const base='/app/webdock', $=id=>document.getElementById(id);let items=[], results=new Map(), current='', editing='', busy=false;
const collapsedGroups = new Set();
try {
  const saved = JSON.parse(localStorage.getItem('webdock-collapsed-groups') || '[]');
  if (Array.isArray(saved)) for (const name of saved) if (typeof name === 'string') collapsedGroups.add(name);
} catch {}
function groupSection(name, count, searching, index) {
  const section = el('section', '', 'bookmark-group');
  const body = el('div', '', 'group-items');
  body.id = 'bookmark-group-' + index;
  const header = document.createElement('button');
  header.type = 'button';
  header.className = 'group';
  header.setAttribute('aria-controls', body.id);
  const arrow = el('span', '', 'group-chevron');
  arrow.setAttribute('aria-hidden', 'true');
  const label = el('span', name, 'group-label');
  const total = el('span', String(count), 'group-count');
  header.append(arrow, label, total);
  function sync() {
    const expanded = searching || !collapsedGroups.has(name);
    header.setAttribute('aria-expanded', String(expanded));
    header.title = searching ? '搜索时自动展开匹配分类' : (expanded ? '折叠 ' : '展开 ') + name;
    body.hidden = !expanded;
  }
  header.disabled = searching;
  header.onclick = () => {
    if (collapsedGroups.has(name)) collapsedGroups.delete(name);
    else collapsedGroups.add(name);
    try { localStorage.setItem('webdock-collapsed-groups', JSON.stringify([...collapsedGroups])); } catch {}
    sync();
  };
  sync();
  section.append(header, body);
  $('list').append(section);
  return body;
}
function note(s){$('notice').textContent=s;}
function urlOf(raw){let t=raw.trim();if(!/^[a-z][a-z0-9+.-]*:\/\//i.test(t))t='https://'+t;const u=new URL(t);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('仅支持不含账号密码的 HTTP / HTTPS 地址');return u.href;}
async function api(path,method='GET',data){let opt={method,headers:{'X-WebDock-Request':'1'},credentials:'same-origin'};if(data!==undefined){opt.headers['Content-Type']='application/json';opt.body=JSON.stringify(data);}let r=await fetch(base+'/api/'+path,opt);if(!r.ok){let e;try{e=(await r.json()).error}catch{}throw Error(e||'HTTP '+r.status)}return r.json();}
function button(text,title,fn,cls=''){let b=document.createElement('button');b.type='button';b.textContent=text;b.title=title;b.setAttribute('aria-label',title);b.className=cls;b.onclick=fn;return b;}
function el(tag,text='',cls=''){const x=document.createElement(tag);x.textContent=text;x.className=cls;return x;}
function status(b){let r=results.get(b.id);if(!r)return '尚未检测';if(r.state==='checking')return '检测中…';if(r.state==='reachable'||r.state==='http_error')return `HTTP ${r.code} · ${r.ms}ms · ${r.frame==='restricted'?'存在嵌入策略':'iframe 未确认'}`;return r.state==='blocked'?'策略禁止探测':r.state==='failed'?'连接失败 / 超时':'检测未完成';}
function render(){
 const q=$('search').value.toLowerCase();
 let filtered=items.filter(b=>[b.name,b.url,b.category].some(x=>x.toLowerCase().includes(q)));
 if(typeof orderedBookmarks==='function')filtered=orderedBookmarks(filtered);
 $('list').replaceChildren();let groups=new Map();
 for(const b of filtered){const g=b.category||'未分类';if(!groups.has(g))groups.set(g,[]);groups.get(g).push(b);}
 let groupIndex=0;
 for(const [g,rows] of groups){
  const body=groupSection(g,rows.length,Boolean(q),++groupIndex);
  for(const b of rows){
   const r=results.get(b.id),c=r?.state==='reachable'?'good':r&&r.state!=='checking'?'bad':'';
   const row=el('div','','item'+(current===b.url?' active':''));
   row.append(el('span','','dot '+c),button(b.name,'打开 '+b.name,()=>typeof activateBookmark==='function'?activateBookmark(b):open(b.url),'open'),button('⋯','编辑 '+b.name,()=>edit(b),'mini'));body.append(row);
  }
 }
 if(typeof renderDesktop==='function')renderDesktop();
}
let bookmarksLoaded=false;
async function load(){items=await api('bookmarks');bookmarksLoaded=true;render()}
function open(raw){try{let u=urlOf(raw);if(new URL(u).origin===location.origin)throw Error('安全限制：不在 iframe 中加载当前 fnOS 同源地址，请使用外部打开。');current=u;$('address').value=u;if(location.protocol==='https:'&&new URL(u).protocol==='http:'){note('HTTPS 页面可能阻止 HTTP iframe，请在新标签页打开或为服务配置 HTTPS。');}else{note('正在请求网页；浏览器不会可靠报告跨域 iframe 加载失败。若空白，请使用 ↗ 外部打开。');}$('dashboard').hidden=true;$('viewer').hidden=false;$('viewer').src=u;render()}catch(e){note(e.message)}}
function home(){$('viewer').removeAttribute('src');$('viewer').hidden=true;$('dashboard').hidden=false;current='';note('');render()}
function edit(b=null){editing=b?.id||'';$('editTitle').textContent=b?'编辑书签':'新建书签';$('name').value=b?.name||'';$('url').value=b?.url||'';$('category').value=b?.category||'';$('editor').showModal();}
async function remove(b){if(!confirm('删除书签「'+b.name+'」？'))return;try{await api('bookmarks/'+b.id,'DELETE');results.delete(b.id);await load();note('书签已删除')}catch(e){note(e.message)}}
async function check(b){if(results.get(b.id)?.state==='checking')return;results.set(b.id,{state:'checking'});render();try{let r=await api('check','POST',{url:b.url});if(items.find(x=>x.id===b.id)?.url===b.url)results.set(b.id,r);}catch(e){results.set(b.id,{state:'failed'});note('检测失败：'+e.message)}render()}
$('all').onclick=async()=>{if(busy)return;busy=true;$('all').disabled=true;let batch=[...items];for(let i=0;i<batch.length;i++){$('summary').textContent=`检测 ${i+1} / ${batch.length}`;await check(batch[i]);await new Promise(r=>setTimeout(r,320))}$('summary').textContent=`检测完成 · ${batch.length} 条`;$('all').disabled=false;busy=false};
$('editform').onsubmit=async e=>{e.preventDefault();try{let b={name:$('name').value.trim(),url:urlOf($('url').value),category:$('category').value.trim()};await api(editing?'bookmarks/'+editing:'bookmarks',editing?'PUT':'POST',b);results.delete(editing);$('editor').close();await load();note('书签已保存')}catch(e){note(e.message);alert(e.message)}};
$('navigate').onsubmit=e=>{e.preventDefault();open($('address').value)};$('home').onclick=home;$('reload').onclick=()=>{if(current)open(current)};$('external').onclick=()=>{try{window.open(urlOf($('address').value),'_blank','noopener,noreferrer')}catch(e){note(e.message)}};$('save').onclick=()=>{try{let u=urlOf($('address').value);edit();$('url').value=u;$('name').value=new URL(u).hostname}catch(e){note(e.message)}};$('add').onclick=()=>edit();$('cancel').onclick=()=>$('editor').close();$('search').oninput=render;$('theme').onclick=()=>{let dark=document.documentElement.dataset.theme==='dark'||(!document.documentElement.dataset.theme&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=dark?'light':'dark';try{localStorage.setItem('webdock-theme',document.documentElement.dataset.theme)}catch{}};try{let t=localStorage.getItem('webdock-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}const initialBookmarks=load().catch(e=>note('无法读取书签：'+e.message));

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
$('update-open').onclick=()=>{$('update-dialog').showModal();requestUpdate('update','GET');};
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

// Keep the page and its iframe mounted; only the sidebar visibility changes.
const sidebarStorageKey='webdock-sidebar-collapsed';
let sidebarCollapsed=false;
try{sidebarCollapsed=localStorage.getItem(sidebarStorageKey)==='1';}catch{}
function setSidebarCollapsed(collapsed,save=false){
  sidebarCollapsed=Boolean(collapsed);
  $('sidebar').hidden=sidebarCollapsed;
  const toggle=$('sidebar-toggle');
  const label=sidebarCollapsed?'展开左侧面板':'收起左侧面板';
  toggle.setAttribute('aria-expanded',String(!sidebarCollapsed));
  toggle.setAttribute('aria-label',label);
  toggle.title=label;
  if(save){try{localStorage.setItem(sidebarStorageKey,sidebarCollapsed?'1':'0');}catch{}}
}
$('sidebar-toggle').onclick=()=>setSidebarCollapsed(!sidebarCollapsed,true);
setSidebarCollapsed(sidebarCollapsed);
