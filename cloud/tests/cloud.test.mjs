import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Miniflare} from 'miniflare';
import {handleApi} from '../worker/index.js';
import {emptyBook,validateBook,readBackup,mergeBooks} from '../web/book.js';
import {CloudLedger} from '../web/sync.js';
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-08-01',d1Databases:['DB']});
after(()=>mf.dispose());
const db=await mf.getD1Database('DB');
await db.prepare(await readFile(new URL('../drizzle/0000_rich_madame_web.sql',import.meta.url),'utf8')).run();
const row=(id,cents=1234)=>({id,name:'测试咖啡',date:'2026-12-05',kind:'expense',status:'confirmed',category:'餐饮',cents,source:'手动'});
const withRow=id=>({...emptyBook(),rows:[row(id)]});
async function api(user,method='GET',body,extra={}){
 const headers={'Origin':'https://ledger.test',...extra};
 if(user){headers['oai-authenticated-user-id']=user;headers['oai-authenticated-user-email']=user+'@example.test';}
 if(body)headers['Content-Type']='application/json';
 const response=await handleApi(new Request('https://ledger.test/api/ledger',{method,headers,body:body?JSON.stringify(body):undefined}),{DB:db});
 return {status:response.status,payload:await response.json()};
}
function requestAs(user){return async(method,body)=>{const r=await api(user,method,body);if(r.status!==200){const error=new Error(r.payload.error);error.status=r.status;error.payload=r.payload;throw error;}return r.payload;};}
const memory=()=>{const values=new Map();return {setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k)??null};};
const client=(user,tabId,storage=memory(),request=requestAs(user))=>new CloudLedger({userId:user,tabId,storage,request});
test('private ledger endpoints reject anonymous reads and cross-origin writes',async()=>{
 assert.equal((await api(null)).status,401);
 assert.equal((await api('alice','GET',undefined,{'X-Qianji-User':'bob'})).status,401);
 assert.equal((await api('alice','PUT',{revision:0,book:emptyBook()},{Origin:'https://other.test'})).status,403);
});
test('two devices share a ledger while another account stays isolated',async()=>{
 const a=client('device-user','phone'),b=client('device-user','desktop');
 await a.initialize();await b.initialize();
 assert(a.save(withRow('coffee')));await a.flush();
 assert.equal(a.state,'synced');await b.refresh();
 assert.equal(b.book.rows[0].id,'coffee');
 assert.equal((await api('other-user')).payload.book.rows.length,0);
});
test('simultaneous device writes cannot silently overwrite each other',async()=>{
 const a=client('race-user','a'),b=client('race-user','b');await a.initialize();await b.initialize();
 a.save(withRow('a'));b.save(withRow('b'));await Promise.all([a.flush(),b.flush()]);
 const conflict=a.conflict?a:b,winner=a.conflict?b:a;
 assert.equal(conflict.state,'conflict');assert.equal(winner.state,'synced');
 assert.equal((await api('race-user')).payload.book.rows[0].id,winner.book.rows[0].id);
 await conflict.resolve('remote');assert.deepEqual(conflict.book,winner.book);
});
test('offline edits survive reload and resume once the network returns',async()=>{
 const storage=memory();let offline=false;
 const request=async(...args)=>{if(offline)throw new Error('offline');return requestAs('offline-user')(...args);};
 const a=client('offline-user','phone',storage,request);await a.initialize();offline=true;
 a.save(withRow('offline-row'));await a.flush();assert.equal(a.dirty,true);a.stop();
 const b=client('offline-user','phone',storage,request);await b.initialize();assert.equal(b.book.rows[0].id,'offline-row');
 offline=false;await b.refresh();assert.equal(b.dirty,false);
 assert.equal((await api('offline-user')).payload.book.rows[0].id,'offline-row');b.stop();
});
test('edits made during an upload are included in a second save',async()=>{
 let release,started;
 const gate=new Promise(resolve=>{started=resolve;});let first=true;
 const remote=requestAs('typing-user');
 const request=async(method,body)=>{if(method==='PUT'&&first){first=false;started();await new Promise(resolve=>{release=resolve;});}return remote(method,body);};
 const a=client('typing-user','phone',memory(),request);await a.initialize();
 a.save(withRow('first'));await gate;
 a.save({...emptyBook(),rows:[row('first'),row('second')]});release();await a.flush();
 assert.equal((await api('typing-user')).payload.book.rows.length,2);
});
test('a stale refresh never replaces edits made while it was in flight',async()=>{
 let release;const actual=requestAs('refresh-user');let slow=false;
 const request=async(method,body)=>{const payload=await actual(method,body);if(method==='GET'&&slow)await new Promise(resolve=>{release=resolve;});return payload;};
 const a=client('refresh-user','phone',memory(),request);await a.initialize();slow=true;
 const refresh=a.refresh();while(!release)await new Promise(resolve=>setTimeout(resolve,1));
 a.save(withRow('newer'));release();await refresh;await a.flush();assert.equal(a.book.rows[0].id,'newer');
});
test('legacy and current backups keep assets budgets rules and deduplicate reimports',()=>{
 const incoming={...withRow('old'),assets:[{id:'bank',name:'银行卡',group:'cash',cents:45600,date:'2026-12-05',deposits:[{id:'salary',date:'2026-12-05',cents:10000}]}],budgets:{'2026-12':300000},rules:{coffee:'餐饮'},customCategories:['学习']};
 const legacy=readBackup(JSON.stringify(incoming));
 const cloud=readBackup(JSON.stringify({format:'qianji-cloud-backup',version:1,book:incoming}));
 assert.deepEqual(legacy,cloud);assert.deepEqual(mergeBooks(legacy,cloud),legacy);
 assert.throws(()=>validateBook({...emptyBook(),rows:[row('dupe'),row('dupe')]}));
 assert.throws(()=>readBackup(JSON.stringify({format:'qianji-cloud-backup',version:99,book:incoming})));
});
test('invalid input does not alter a saved cloud ledger',async()=>{
 const valid=await api('validate-user','PUT',{revision:0,book:withRow('saved')});assert.equal(valid.status,200);
 const invalid=await api('validate-user','PUT',{revision:1,book:{...withRow('bad'),budgets:{'bad-month':-1}}});assert.equal(invalid.status,400);
 assert.equal((await api('validate-user')).payload.book.rows[0].id,'saved');
});
