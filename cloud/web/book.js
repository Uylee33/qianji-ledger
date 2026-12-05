export const emptyBook=()=>({rows:[],assets:[],rules:{},budgets:{},imports:[],customCategories:[]});
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const amount=value=>Number.isSafeInteger(value)&&value>=0&&value<=9999999900;
const date=value=>typeof value==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(value)&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
export function validateBook(input) {
  if(!record(input))throw new Error('账本格式无法读取。');
  const defaults=emptyBook();
  const book={...defaults,...input};
  if(Object.keys(input).some(key=>!Object.hasOwn(defaults,key)))throw new Error('账本包含不支持的数据字段。');
  if(!Array.isArray(book.rows)||!Array.isArray(book.assets)||!Array.isArray(book.imports)||!Array.isArray(book.customCategories)||!record(book.rules)||!record(book.budgets))throw new Error('账本缺少有效的交易、资产或预算。');
  if(book.rows.length>50000||book.assets.length>1000||book.imports.length>10000||book.customCategories.length>500)throw new Error('账本超出当前支持的记录数量。');
  const ids=new Set();
  for(const row of book.rows){
    if(!record(row)||typeof row.id!=='string'||!row.id||row.id.length>160||ids.has(row.id)||typeof row.name!=='string'||row.name.length>1000||!amount(row.cents)||!['expense','refund','transfer','income'].includes(row.kind)||!['pending','confirmed'].includes(row.status)||(!date(row.date)&&!(row.status==='pending'&&!row.date))||typeof row.category!=='string')throw new Error('账本中有无效的交易记录。');
    ids.add(row.id);
  }
  ids.clear();
  for(const asset of book.assets){
    if(!record(asset)||typeof asset.id!=='string'||!asset.id||ids.has(asset.id)||typeof asset.name!=='string'||!['cash','restricted','physical','debt'].includes(asset.group)||!date(asset.date)||(asset.cents!==null&&!amount(asset.cents))||asset.deposits&&!Array.isArray(asset.deposits))throw new Error('账本中有无效的资产记录。');
    const deposits=new Set();
    for(const entry of asset.deposits??[]){
      if(!record(entry)||typeof entry.id!=='string'||!entry.id||deposits.has(entry.id)||!date(entry.date)||!amount(entry.cents))throw new Error('账本中有无效的存入记录。');
      deposits.add(entry.id);
    }
    ids.add(asset.id);
  }
  for(const [month,cents] of Object.entries(book.budgets))if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||!amount(cents))throw new Error('预算月份或金额无效。');
  for(const [key,value] of Object.entries(book.rules))if(!key||typeof value!=='string'||value.length>1000||['__proto__','constructor','prototype'].includes(key))throw new Error('商户分类规则无效。');
  if(book.customCategories.some(value=>typeof value!=='string'||!value.trim()||value.length>1000))throw new Error('自定义分类无效。');
  return JSON.parse(JSON.stringify(book));
}
export function readBackup(text) {
  const parsed=JSON.parse(text);
  if(parsed.format==='qianji-cloud-backup'&&parsed.version!==1)throw new Error('此备份版本暂不支持。');
  return validateBook(parsed.format==='qianji-cloud-backup'?parsed.book:parsed.real??parsed);
}
export function mergeBooks(current,incoming) {
  const rows=new Map(current.rows.map(row=>[row.id,row]));
  for(const row of incoming.rows)if(!rows.has(row.id))rows.set(row.id,row);
  const assets=new Map(current.assets.map(asset=>[asset.id,structuredClone(asset)]));
  for(const asset of incoming.assets){
    if(!assets.has(asset.id)){assets.set(asset.id,asset);continue;}
    const stored=assets.get(asset.id);
    const entries=new Map((stored.deposits??[]).map(entry=>[entry.id,entry]));
    for(const entry of asset.deposits??[])if(!entries.has(entry.id))entries.set(entry.id,entry);
    stored.deposits=[...entries.values()];
  }
  const imports=new Map(current.imports.map(item=>[JSON.stringify(item),item]));
  for(const item of incoming.imports)imports.set(JSON.stringify(item),item);
  return validateBook({rows:[...rows.values()],assets:[...assets.values()],rules:{...incoming.rules,...current.rules},budgets:{...incoming.budgets,...current.budgets},imports:[...imports.values()],customCategories:[...new Set([...current.customCategories,...incoming.customCategories])]});
}
