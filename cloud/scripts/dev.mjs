// Preview-only identity. This file is excluded from the production Worker bundle.
import {Miniflare} from 'miniflare';
import {readFile} from 'node:fs/promises';
import http from 'node:http';
const mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-01',d1Databases:['DB']});
const db=await mf.getD1Database('DB');
await db.prepare(await readFile('drizzle/0000_rich_madame_web.sql','utf8')).run();
const portArg=process.argv.indexOf('--port');
const port=Number(process.env.PORT||(portArg>=0?process.argv[portArg+1]:3000));
http.createServer(async(req,res)=>{
  try{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const headers=new Headers();
    for(const [key,value] of Object.entries(req.headers))if(typeof value==='string')headers.set(key,value);
    const previewId=req.headers.cookie?.includes('preview-user=b')?'preview-user-b':'preview-user-a';
    headers.set('oai-authenticated-user-id',previewId);
    headers.set('oai-authenticated-user-email',previewId+'@example.test');
    const response=await mf.dispatchFetch('http://'+req.headers.host+req.url,{method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined});
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500);res.end('Preview failed');}
}).listen(port,'0.0.0.0',()=>console.log('Local preview at http://localhost:'+port));
