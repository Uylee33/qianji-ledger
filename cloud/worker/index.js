import {emptyBook,validateBook} from '../web/book.js';
const apiHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:apiHeaders});
const MAX_BYTES=8*1024*1024;
export function identity(request) {
  const id=request.headers.get('oai-authenticated-user-id');
  const email=request.headers.get('oai-authenticated-user-email');
  return id&&email?{id,email}:null;
}
async function snapshot(db,userId){
  const row=await db.prepare('SELECT revision, book_json, updated_at FROM ledgers WHERE user_id = ?').bind(userId).first();
  return row?{revision:row.revision,book:JSON.parse(row.book_json),updatedAt:row.updated_at}:{revision:0,book:emptyBook(),updatedAt:null};
}
export async function handleApi(request,env) {
  const url=new URL(request.url);
  const user=identity(request);
  if(url.pathname==='/api/session'&&request.method==='GET')return json({user});
  if(!user)return json({error:'请先登录后访问云账本。'},401);
  const expectedUser=request.headers.get('X-Qianji-User');
  if(expectedUser&&expectedUser!==user.id)return json({error:'账号已切换，请重新载入云账本。'},401);
  if(url.pathname!=='/api/ledger')return json({error:'没有此接口。'},404);
  if(request.method==='GET')return json(await snapshot(env.DB,user.id));
  if(request.method!=='PUT')return json({error:'不支持此操作。'},405);
  if(request.headers.get('Origin')!==url.origin)return json({error:'请从钱迹页面保存账本。'},403);
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'请求格式无效。'},415);
  if(Number(request.headers.get('Content-Length'))>MAX_BYTES)return json({error:'账本超过 8 MB，请先导出备份。'},413);
  let bytes=0, chunks=[];
  const reader=request.body?.getReader();
  if(!reader)return json({error:'请求为空。'},400);
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    bytes+=value.length;
    if(bytes>MAX_BYTES){await reader.cancel();return json({error:'账本超过 8 MB，请先导出备份。'},413);}
    chunks.push(value);
  }
  let book,revision;
  try {
    const body=JSON.parse(await new Blob(chunks).text());
    revision=body.revision;
    if(!Number.isSafeInteger(revision)||revision<0)throw new Error('账本版本无效。');
    book=validateBook(body.book);
  } catch(error){return json({error:error instanceof SyntaxError?'请求格式无法读取。':error.message},400);}
  const updatedAt=new Date().toISOString();
  const statement=revision===0
    ?env.DB.prepare('INSERT OR IGNORE INTO ledgers (user_id, revision, book_json, updated_at) VALUES (?, 1, ?, ?) RETURNING revision, updated_at').bind(user.id,JSON.stringify(book),updatedAt)
    :env.DB.prepare('UPDATE ledgers SET book_json = ?, revision = revision + 1, updated_at = ? WHERE user_id = ? AND revision = ? RETURNING revision, updated_at').bind(JSON.stringify(book),updatedAt,user.id,revision);
  const saved=await statement.first();
  if(!saved)return json({error:'其他设备已更新账本，请先核对版本。',...(await snapshot(env.DB,user.id))},409);
  return json({revision:saved.revision,updatedAt:saved.updated_at});
}
export function createHandler(assets){
  return {async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname.startsWith('/api/')){
      try{return await handleApi(request,env);}
      catch{return json({error:'云端暂时不可用，本机修改仍可导出。'},503);}
    }
    if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405});
    const asset=assets[url.pathname==='/'?'/index.html':url.pathname];
    if(!asset)return new Response('Not found',{status:404});
    const content=asset.encoding==='base64'?Uint8Array.from(atob(asset.content),c=>c.charCodeAt(0)):asset.content;
    return new Response(request.method==='HEAD'?null:content,{headers:{'Content-Type':asset.type,'Cache-Control':url.pathname.startsWith('/ocr/')?'public, max-age=86400':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
  }};
}
