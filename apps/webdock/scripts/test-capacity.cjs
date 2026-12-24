'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const app=fs.readFileSync(path.join(__dirname,'../web/app.js'),'utf8');
const desk=fs.readFileSync(path.join(__dirname,'../web/desktop.js'),'utf8');
function section(text,start,end){const a=text.indexOf(start),b=text.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return text.slice(a,b);}
const items=Array.from({length:10000},(_,i)=>({id:i.toString(16).padStart(32,'0'),category:'Category '+i,name:'Bookmark '+i,url:'https://example.com/'+i}));
let seq=0;
const ctx=vm.createContext({assert,items,$:()=>({}),crypto:{randomUUID:()=>String(++seq)},PAGE_SIZE:100});
vm.runInContext(section(app,'const pageStates=new Map();','function appendPager(')+section(desk,'const MAX_DESKTOP_TILES=','function themeDesktop(')+String.raw`
 reconcileDesktop();
 assert.equal(desktop.order.length,10000);
 assert.equal(new Set(desktop.order).size,10000);
 assert.equal(desktop.tiles.filter(t=>t.kind==='group').length,AUTO_GROUP_LIMIT);
 assert.ok(desktop.tiles.length<=MAX_DESKTOP_TILES);
 const order=desktop.order.slice();
 reconcileDesktop();
 assert.equal(desktop.order.join(','),order.join(','));
 const groups=new Set(desktop.tiles.filter(t=>t.kind==='group').map(t=>t.ref));
 assert.equal(items.filter(b=>!groups.has(categoryOf(b))).length,10000-AUTO_GROUP_LIMIT);
 const first=pageRows('test',items);
 assert.equal(first.rows.length,100);
 assert.equal(first.pages,100);
 pageStates.set('test',99);
 assert.equal(pageRows('test',items).rows[99].id,items[9999].id);
 assert.equal(pageRows('test',items.slice(0,1)).page,0);
`,ctx);
console.log('large collections: 10000 bookmarks, bounded automatic group tiles, stable ordering and page bounds passed');
