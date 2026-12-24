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
assert.match(desktop,/\['↗','新标签页打开',\(\)=>open\(b\.url\)\]/);
function section(text,begin,end){
 const a=text.indexOf(begin),b=text.indexOf(end,a+begin.length);
 assert.ok(a>=0&&b>a,'missing source section '+begin);
 return text.slice(a,b);
}
const launches=[],notices=[];
const nodes=new Map([['address',{value:''}],['command-dialog',{open:false}]]);
const ctx=vm.createContext({
 URL,assert,launches,notices,
 items:[{id:'a',name:'NAS',url:'http://192.168.1.10:8000/',category:'Local'},{id:'b',name:'Media',url:'https://media.example/',category:'Media'}],
 window:{open:(...args)=>launches.push(args)},note:s=>notices.push(s),
 $:id=>nodes.get(id),closeCommand(){nodes.get('command-dialog').open=false;},
 showCommand(){nodes.get('command-dialog').open=true;},renderCommand(){}
});
const code=section(source,'function urlOf(','async function api(')
 +section(source,'// BEGIN SITE LAUNCH','// END SITE LAUNCH')
 +section(source,'function runCommand(','function edit(')
 +section(desktop,'function activateBookmark(','function bookmarkIcon(');
vm.runInContext(code+String.raw`
 activateBookmark(items[0]);
 assert.equal(launches[0][0],'http://192.168.1.10:8000/');
 runCommand('NAS');
 runCommand('media.example');
 runCommand('https://example.com/foo');
 runCommand('http://192.168.1.10:8000/');
 open('https://webdock.example/app/webdock');
 assert.equal(launches.length,6);
 assert.equal(launches[2][0],'https://media.example/');
 assert.equal(launches[3][0],'https://example.com/foo');
 for(const args of launches){
  assert.equal(args[1],'_blank');
  assert.equal(args[2],'noopener,noreferrer');
 }
 open('ftp://example.com');
 open('https://user:password@example.com');
 open('javascript://example.com');
 assert.equal(launches.length,6);
 assert.equal(notices.length,3);
 runCommand('unknown search');
 assert.equal(launches.length,6);
 assert.equal($('command-dialog').open,true);
`,ctx);
console.log('tab launch: DOM bindings, unified bookmark/search launch, secure target, URL validation passed');
