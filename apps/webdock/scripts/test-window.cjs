'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..','web');
const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
const desktopSource=fs.readFileSync(path.join(root,'desktop.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length,'duplicate HTML IDs');
for(const match of (source+'\n'+desktopSource).matchAll(/\$\('([^']+)'\)/g)){
 assert.ok(ids.includes(match[1]),'missing DOM ID '+match[1]);
}
const start=source.indexOf('// BEGIN APP WINDOW MODEL');
const end=source.indexOf('function closeCommand()',start);
assert.ok(start>=0&&end>start,'missing application window implementation');
class FakeNode{
 constructor(tag='div'){
  this.tagName=tag.toUpperCase();this.children=[];this.attrs={};this.hidden=false;this.srcWrites=0;this.classes=new Set();
  this.classList={add:(...xs)=>xs.forEach(x=>this.classes.add(x)),remove:(...xs)=>xs.forEach(x=>this.classes.delete(x)),toggle:(x,on)=>{if(on)this.classes.add(x);else this.classes.delete(x);},contains:x=>this.classes.has(x)};
 }
 set src(value){this._src=value;this.srcWrites++;}
 get src(){return this._src;}
 append(...nodes){for(const n of nodes){if(n&&typeof n==='object'){n.parentNode=this;this.children.push(n);}}}
 replaceChildren(...nodes){for(const n of this.children)n.parentNode=null;this.children=[];this.append(...nodes);}
 remove(){if(this.parentNode){const p=this.parentNode;p.children=p.children.filter(x=>x!==this);this.parentNode=null;}}
 setAttribute(k,v){this.attrs[k]=String(v);}
 addEventListener(){}
 matches(){return false;}
 contains(){return false;}
 showModal(){this.open=true;}
 close(){this.open=false;}
}
const nodes=new Map(ids.map(id=>[id,new FakeNode()]));
const $=id=>{assert.ok(nodes.has(id),'unknown element '+id);return nodes.get(id);};
const el=(tag,text='',cls='')=>{const n=new FakeNode(tag);n.textContent=text;n.className=cls;return n;};
const button=(text,title,fn,cls='')=>{const n=el('button',text,cls);n.title=title;n.onclick=fn;return n;};
const warnings=[];
const ctx=vm.createContext({
 $,el,button,paintAction(){},items:[{id:'a',name:'Media',url:'https://media.example/'},{id:'b',name:'NAS',url:'https://nas.example/'}],
 desktop:{icons:{},favicons:true},desktopEditing:false,current:'',
 document:{createElement:tag=>new FakeNode(tag),documentElement:new FakeNode('html'),activeElement:null},
 location:{origin:'https://webdock.example',protocol:'https:'},localStorage:{getItem:()=>null},
 URL, setTimeout:()=>1,clearTimeout(){},closeCommand(){},render(){},note:s=>warnings.push(s),
 urlOf:raw=>new URL(raw).href,assert
});
vm.runInContext(source.slice(start,end)+String.raw`
 const first='https://media.example/',second='https://nas.example/';
 open(first,items[0]);
 assert.equal(appWindows.apps.length,1);
 const a=appWindows.active,frame=a.frame;
 assert.equal(frame.srcWrites,1);
 assert.equal(frame.attrs.sandbox,'allow-scripts allow-forms');
 assert.equal(frame.referrerPolicy,'no-referrer');
 assert.equal($('viewer-controls').hidden,false);
 open(second,items[1]);
 const b=appWindows.active;
 assert.equal(appWindows.apps.length,2);
 assert.equal(a.panel.hidden,true);
 assert.equal(b.panel.hidden,false);
 assert.equal($('dock-apps').children.length,2);
 activateApp(a.id);
 assert.equal(a.panel.hidden,false);
 assert.equal(b.panel.hidden,true);
 assert.equal(a.frame,frame);
 assert.equal(frame.srcWrites,1);
 toggleAppMax(a.id);
 assert.equal(a.maximized,true);
 assert.equal($('dashboard').hidden,true);
 assert.equal(a.panel.classes.has('is-maximized'),true);
 minimizeApp(a.id);
 assert.equal(current,'');
 assert.equal($('dashboard').hidden,false);
 assert.equal($('viewer-controls').hidden,false);
 assert.equal(a.minimized,true);
 activateApp(a.id);
 assert.equal(a.maximized,true);
 toggleAppMax(a.id);
 assert.equal(a.maximized,false);
 open(first,items[0]);
 assert.equal(appWindows.apps.length,2);
 assert.equal(a.frame,frame);
 assert.equal(frame.srcWrites,1);
 home();
 assert.ok(appWindows.apps.every(x=>x.minimized));
 assert.equal($('app-workspace').hidden,true);
 assert.equal($('dock-apps').children.length,2);
 activateApp(b.id);
 previousPage();
 assert.equal(appWindows.activeId,a.id);
 reloadApp(a.id);
 assert.equal(frame.srcWrites,2);
 closeApp(a.id);
 assert.equal(a.panel.parentNode,null);
 assert.equal(a.dockButton.parentNode,null);
 assert.equal(appWindows.activeId,b.id);
 closeApp(b.id);
 assert.equal(current,'');
 assert.equal($('viewer-controls').hidden,true);
 assert.equal($('app-workspace').children.length,0);
 assert.equal($('dock-apps').children.length,0);
 open('https://webdock.example/');
 assert.equal(appWindows.apps.length,0,'same-origin iframe should be refused');
 const model=new WebAppWindows(2);
 const x=model.open(first,'A').app;
 const y=model.open(second,'B').app;
 assert.equal(model.open('https://third.example/','C'),null);
 assert.equal(model.open(first,'A').app,x);
 assert.equal(model.apps.length,2);
 model.minimizeAll();model.activate(y.id);model.close(y.id);
 assert.equal(model.active,null,'closing should not reopen minimized app');
`,ctx);
console.log('web app dock: DOM bindings, iframe identity, switch, minimize, maximize, restore, close, dedupe and cap passed');
