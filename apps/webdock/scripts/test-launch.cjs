'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..','web');
const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
const desktop=fs.readFileSync(path.join(root,'desktop.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length,'duplicate HTML IDs');
for(const match of (source+'\n'+desktop).matchAll(/\$\('([^']+)'\)/g)){
 assert.ok(ids.includes(match[1]),'missing DOM ID '+match[1]);
}
assert.doesNotMatch(html+source+desktop,/<iframe\b|createElement\(['"]iframe|WebAppWindows|app-workspace|viewer-dock|bookmark-open-mode|pref-dock/);
assert.doesNotMatch(html+source+desktop,/view-switch|fast-layout|desktop-editbar|tile-dialog|component-dialog|desktop-grid|floating-tile|size-handle|desktopEditing|preferLibrary/);
assert.equal([...source.matchAll(/window\.open\(/g)].length,1,'all launches use one function');
assert.doesNotMatch(desktop,/window\.open\(/);
assert.match(desktop,/\['↗','新标签页打开',\(\)=>launchSite\(b\.url\)\]/);
assert.doesNotMatch(source+desktop,/\bfunction\s+open\s*\(/,'must not shadow native window.open');
function section(text,begin,end){
 const a=text.indexOf(begin),b=text.indexOf(end,a+begin.length);
 assert.ok(a>=0&&b>a,'missing source section '+begin);
 return text.slice(a,b);
}
const launches=[],notices=[];
const nodes=new Map([['lookup',{value:''}]]);let renders=0;
const ctx=vm.createContext({
 URL,assert,launches,notices,
 items:[{id:'a',name:'NAS',url:'http://192.168.1.10:8000/',category:'Local'},{id:'b',name:'Media',url:'https://media.example/',category:'Media'}],
 note:s=>notices.push(s),
 $:id=>nodes.get(id),pageStates:new Map(),renderLibrary(){renders++;}
});
// In browsers the global scope and window share the same open property.
vm.runInContext('globalThis.window=globalThis; globalThis.open=(...args)=>launches.push(args); globalThis.nativeOpen=globalThis.open;',ctx);
const code=section(source,'function urlOf(','async function api(')
 +section(source,'// BEGIN SITE LAUNCH','// END SITE LAUNCH')
 +section(source,'// BEGIN LIBRARY SEARCH','// END LIBRARY SEARCH')
 +section(desktop,'function activateBookmark(','function bookmarkIcon(');
vm.runInContext(code+String.raw`
 assert.equal(window.open,nativeOpen,'native browser open must not be overwritten');
 activateBookmark(items[0]);
 assert.equal(launches[0][0],'http://192.168.1.10:8000/');
 submitLibrarySearch('NAS');
 submitLibrarySearch('media.example');
 submitLibrarySearch('https://example.com/foo');
 submitLibrarySearch('http://192.168.1.10:8000/');
 launchSite('https://webdock.example/app/webdock');
 assert.equal(launches.length,6);
 assert.equal(launches[2][0],'https://media.example/');
 assert.equal(launches[3][0],'https://example.com/foo');
 for(const args of launches){
  assert.equal(args[1],'_blank');
  assert.equal(args[2],'noopener,noreferrer');
 }
 launchSite('ftp://example.com');
 launchSite('https://user:password@example.com');
 launchSite('javascript://example.com');
 assert.equal(launches.length,6);
 assert.equal(notices.length,3);
 submitLibrarySearch('unknown search');
 assert.equal(launches.length,6);
 assert.equal($('lookup').value,'unknown search');
 assert.equal(pageStates.get('library'),0);
`,ctx);
assert.equal(renders,1);
assert.doesNotMatch(html+source+desktop,/command-dialog|command-results|quick-update-dot|id="quick-open"|showCommand|closeCommand|renderCommand|runCommand/);
assert.match(html,/<dialog id="settings-dialog"[\s\S]*?id="update-open"[\s\S]*?<\/dialog>/);
assert.match(desktop,/\$\('library-import'\)\.onclick = openImport/);
const handlers={};
const settings={open:true,getBoundingClientRect:()=>({left:600,right:1000,top:0,bottom:800}),addEventListener:(key,fn)=>{handlers[key]=fn},close(value){this.open=false;this.returnValue=value;}};
const dismissButton={};
const dismissContext=vm.createContext({settings,desktopSaving:false,$:()=>dismissButton});
vm.runInContext(section(desktop,'// BEGIN SETTINGS DISMISS','// END SETTINGS DISMISS'),dismissContext);
const inside={target:settings,clientX:750,clientY:50},outside={target:settings,clientX:200,clientY:50};
handlers.pointerdown(inside);handlers.click(inside);assert.equal(settings.open,true);
handlers.pointerdown(inside);handlers.click(outside);assert.equal(settings.open,true);
handlers.pointerdown(outside);handlers.click(outside);assert.equal(settings.open,false);assert.equal(settings.returnValue,'cancel');
settings.open=true;dismissContext.desktopSaving=true;
handlers.pointerdown(outside);handlers.click(outside);assert.equal(settings.open,true);
dismissContext.desktopSaving=false;dismissButton.onclick();assert.equal(settings.open,false);
console.log('browser-global open preserved; library launch, menu removal, updater placement and settings backdrop dismissal passed');
