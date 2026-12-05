import {mkdir,readFile,readdir,writeFile,rm,stat} from 'node:fs/promises';
import path from 'node:path';
const assets={};
async function walk(dir,prefix=''){
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const file=path.join(dir,entry.name);
    if(entry.isDirectory()){await walk(file,prefix);continue;}
    const ext=path.extname(file),binary=ext==='.gz';
    const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8','.gz':'application/gzip'};
    const data=await readFile(file);
    assets['/'+(prefix?prefix+'/'+path.relative('../ocr',file).split(path.sep).join('/'):path.relative('web',file).split(path.sep).join('/'))]={type:types[ext]??'application/octet-stream',encoding:binary?'base64':'utf8',content:data.toString(binary?'base64':'utf8')};
  }
}
await walk('web');
if(!await stat('web/ocr').catch(()=>null))await walk('../ocr','ocr');
await rm('dist',{recursive:true,force:true});
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
const worker=(await readFile('worker/index.js','utf8')).replace("import {emptyBook,validateBook} from '../web/book.js';",'');
const book=await readFile('web/book.js','utf8');
await writeFile('dist/server/index.js',book+'\n'+worker+'\nconst assets='+JSON.stringify(assets)+';\nexport default createHandler(assets);\n');
await writeFile('dist/.openai/hosting.json',await readFile('.openai/hosting.json'));
console.log('Built cloud Worker with '+Object.keys(assets).length+' browser assets.');
