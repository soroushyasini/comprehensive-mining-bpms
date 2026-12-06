'use strict';
// Run only against the loopback, disposable mine-history fixture.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const base='http://127.0.0.1:33388',endpoint='/emcore_api/emcore_mine_history.php';
let checks=0;function check(v,m){assert.ok(v,m);checks++;}const rid=()=>crypto.randomBytes(16).toString('hex');
function client(actor){
 let cookie='',token='';
 return {async call(action,data={},status=200,path=endpoint){
  const multipart=data instanceof FormData;
  const body=multipart?data:new URLSearchParams({action,...data});if(multipart)body.set('action',action);
  const r=await fetch(base+path,{method:'POST',body,headers:{'X-MH-Fixture-Actor':actor,...(cookie?{Cookie:cookie}:{}),...(token?{'X-CSRF-Token':token}:{})}});
  const set=r.headers.get('set-cookie');if(set)cookie=set.split(';')[0];
  const text=await r.text();check(r.status===status,`${actor} ${action}: expected ${status}, got ${r.status}: ${text.slice(0,500)}`);
  let value;try{value=JSON.parse(text);}catch{value=text;}if(value.csrf_token)token=value.csrf_token;return value;
 },clearToken(){token='';}};
}
const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
const permitPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
function upload(record,name='report.pdf',content=pdf,request=rid(),version=record.lock_version){
 const data=new FormData();for(const [k,v] of Object.entries({mine_id:record.mine_id,id:record.id,lock_version:version,request_id:request}))data.set(k,String(v));
 data.set('file',new Blob([content],{type:'application/pdf'}),name);return data;
}
async function checkMineStatuses(admin) {
 const minesEndpoint = '/emcore_api/emcore_mines.php';
 const call = (action, data, status) => admin.call(action, data, status, minesEndpoint);
 const mine = {company_id: 1, mine_name: 'آزمون وضعیت معدن', mineral_type: 'مس'};
 const statuses = [
  'دارای پروانه اکتشاف', 'دارای گواهی کشف', 'دارای پروانه بهره‌برداری',
  'در حال دریافت پروانه اکتشاف', 'در حال دریافت گواهی کشف', 'در حال دریافت پروانه بهره‌برداری',
  'ابطال', 'تعیین تکلیف', 'فاقد اطلاعات'
 ];
 for (const status of statuses) {
  const {id} = await call('create', {...mine, status}, 201);
  const {data} = await call('get', {id});
  check(data.status === status, `new status persists: ${status}`);
  await call('delete', {id});
 }
 const {id: spellingId} = await call('create', {...mine, status: 'دارای پروانه بهره برداری'}, 201);
 check((await call('get', {id: spellingId})).data.status === 'دارای پروانه بهره‌برداری', 'old spelling saved with a half-space');
 await call('delete', {id: spellingId});
 await call('create', {...mine, status: 'وضعیت نامعتبر'}, 422);
 await call('update', {...mine, id: 1, status: 'وضعیت نامعتبر'}, 422);
 for (const [id, status, relationship_type] of [[4, 'در حال تمدید', 'owned'], [5, 'منقضی', 'contractor']]) {
  const {data: original} = await call('get', {id});
  const update = {...mine, id, mine_name: original.mine_name, relationship_type, notes: 'یادداشت آزمایشی'};
  await call('create', {...mine, status}, 422);
  await call('update', {...mine, id: 1, status}, 422);
  await call('update', {...update, status});
  const {data: retained} = await call('get', {id});
  check(retained.status === status && retained.notes === update.notes, 'editing other fields retains current legacy status');
  await call('update', {...update, status: 'ابطال'});
  await call('update', {...update, status}, 422);
  check((await call('get', {id})).data.status === 'ابطال', 'stale legacy value cannot overwrite new status');
 }
}
async function checkMinePermits(admin, reader) {
 const path = '/emcore_api/emcore_mine_permits.php';
 const form = (overrides = {}, filename = 'مجوز.png', content = permitPng) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({mine_id:2, permit_type:'exploration_license',
    cadastre_code:'CAD-۱۲۳', license_number:'P-321', ...overrides})) data.set(key, value);
  data.set('file', new Blob([content], {type:'image/png'}), filename);
  return data;
 };
 const settings = await reader.call('list', {mine_id:2}, 200, path);
 check(!settings.can_create && settings.storage_ready && !settings.data.length, 'reader sees an empty permit list with no upload permission');
 await reader.call('upload', form(), 403, path);
 await client('outsider').call('list', {mine_id:2}, 403, path);
 await client('admin').call('upload', form(), 403, path);
 await admin.call('upload', form({permit_type:'unsupported'}), 422, path);
 await admin.call('upload', form({cadastre_code:''}), 422, path);
 await admin.call('upload', form({license_number:''}), 422, path);
 await admin.call('upload', form({}, 'permit.pdf', pdf), 422, path);
 await admin.call('upload', form({}, 'permit.png', pdf), 422, path);
 let id;
 for (const permit_type of ['exploration_license','discovery_certificate','exploitation_license']) {
  ({id} = await admin.call('upload', form({permit_type}), 201, path));
  const replay = await admin.call('upload', form({permit_type}), 200, path);
  check(replay.id === id && replay.replayed, 'retrying the same upload returns the original permit');
 }
 const {data} = await reader.call('list', {mine_id:2}, 200, path);
 check(data.length === 3 && data.every(row => row.license_number === 'P-321' && row.cadastre_code === 'CAD-۱۲۳' && !row.storage_path), 'all three document types retain their own metadata');
 await reader.call('image', {mine_id:1,id}, 404, path);
 check((await reader.call('image', {mine_id:2,id}, 200, path)).includes('PNG'), 'authorized user can open the image');
 await admin.call('delete', {id:2}, 409, '/emcore_api/emcore_mines.php');
 await admin.call('', {enabled:1}, 200, '/fixture/audit-failure');
 try { await admin.call('upload', form({license_number:'rollback'}), 500, path); }
 finally { await admin.call('', {enabled:0}, 200, '/fixture/audit-failure'); }
 check((await reader.call('list', {mine_id:2}, 200, path)).data.length === 3, 'a failed audit rolls back the permit');
}
async function checkHistoryLetters(admin, reader, editor, creator) {
 const mine_id = 7;
 const letter_changes = (add = [], remove = []) => JSON.stringify({add, remove});
 const payload = {mine_id, category_id:1, description:'سابقهٔ مرتبط با نامه', executed_on_fa:'۱۴۰۵/۰۷/۱۲', request_id:rid()};
 const changes = {...payload, letter_changes:letter_changes(['879','880','879'])};
 const offices = await reader.call('letter_registries',{mine_id,term:'نمونه'});
 check(offices.items.length===2, 'mine-history reader can find registries');
 const search = await reader.call('letter_search',{mine_id,registry_id:'11',term:'12'});
 check(search.items.length===1 && search.items[0].id==='879','search excludes inaccessible letters');
 await client('outsider').call('letter_search',{mine_id,registry_id:'11',term:''},403);
 await reader.call('create',changes,403);
 const created = (await creator.call('create',changes,201)).data;
 const replay = await creator.call('create',{...payload,letter_changes:letter_changes(['880','879'])});
 check(replay.replayed && replay.data.id===created.id && replay.data.letters.length===2,'retry deduplicates selected letters regardless of order');
 await creator.call('create',{...payload,letter_changes:letter_changes(['881'])},409);
 const read = await reader.call('get',{mine_id,id:created.id});
 check(read.data.letters.length===1 && read.data.letters[0].letter_id==='879','get checks live access before exposing metadata');
 const listed = await reader.call('list',{mine_id,category_id:1});
 check(listed.data[0].letters.length===1 && !JSON.stringify(listed).includes('دسترسی محدود'),'list omits restricted letters and metadata');
 const linked = created.letters.find(row=>row.letter_id==='879');
 const update = {...payload,id:created.id,lock_version:created.lock_version,description:'سابقهٔ ویرایش‌شده'};
 await reader.call('update',{...update,letter_changes:letter_changes(['881'])},403);
 await editor.call('update',{...update,letter_changes:letter_changes([], [{id:linked.id,reason:''}])},422);
 await editor.call('update',{...update,letter_changes:letter_changes(['999'])},404);
 const other = (await admin.call('create',{...payload,request_id:rid()},201)).data;
 await editor.call('update',{...update,id:other.id,lock_version:other.lock_version,letter_changes:letter_changes([], [{id:linked.id,reason:'سابقهٔ دیگر'}])},404);
 let current = (await editor.call('update',{...update,letter_changes:letter_changes(['881'], [{id:linked.id,reason:'نامهٔ جایگزین'}])})).data;
 check(current.letters.map(row=>row.letter_id).sort().join(',')==='880,881','edit applies additions and authorized removals together');
 await editor.call('update',{...update,letter_changes:letter_changes(['879'])},409);
 current = (await editor.call('update',{...update,lock_version:current.lock_version,letter_changes:letter_changes(['879'])})).data;
 check(current.letters.find(row=>row.letter_id==='879').id===linked.id,'relink reactivates the original link');

 const failure='/fixture/letters-failure';
 await admin.call('',{enabled:1},200,failure);
 try {
  const offline = await reader.call('get',{mine_id,id:created.id});
  check(offline.letters_status==='unavailable' && offline.data.letters.length===0 && offline.data.description===update.description,
   'correspondence outage preserves history and hides unavailable metadata');
  await editor.call('update',{...update,lock_version:current.lock_version,description:'نباید ذخیره شود',letter_changes:letter_changes(['879'])},503);
  current=(await editor.call('update',{...update,lock_version:current.lock_version})).data;
 } finally { await admin.call('',{enabled:0},200,failure); }
 check((await admin.call('get',{mine_id,id:current.id})).data.letters.length===3,'editing the text while offline preserves all links');
}
(async()=>{
 const admin=client('admin'),reader=client('reader'),creator=client('creator'),editor=client('editor'),deleter=client('deleter');
 const settings=await admin.call('lookups');check(settings.storage_ready,'private storage ready');check(settings.categories.length===3,'idempotent category seeds');
 await checkMineStatuses(admin);
 await checkMinePermits(admin, reader);
 for(const c of [reader,creator,editor,deleter])await c.call('lookups');
 await checkHistoryLetters(admin,reader,editor,creator);
 for(const name of ['outsider','no_read'])await client(name).call('lookups',{},403);
 for(const name of ['inactive','anonymous'])await client(name).call('lookups',{},401);
 const noCsrf=client('admin');await noCsrf.call('create',{mine_id:1},403);
 const payload={mine_id:1,category_id:1,description:'پیگیری آزمایشی <img src=x onerror=alert(1)>',executed_on_fa:'۱۴۰۵/۰۷/۱۲',request_id:rid()};
 await reader.call('create',payload,403);
 const created=await creator.call('create',payload,201);let record=created.data;
 check(record.executed_on_en==='2026-10-04','Persian date converted');
 const replay=await creator.call('create',payload);check(replay.replayed && replay.data.id===record.id,'create replay does not duplicate');
 await creator.call('create',{...payload,description:'changed'},409);
 const detail=await reader.call('get',{mine_id:1,id:record.id});check(detail.data.description===payload.description,'reader sees exact text');
 await reader.call('get',{mine_id:2,id:record.id},404);
 check((await reader.call('summary',{mine_id:2})).data.length===0,'mine separation');
 await creator.call('update',{...payload,id:record.id,lock_version:record.lock_version},403);
 const updated=await editor.call('update',{...payload,id:record.id,lock_version:record.lock_version,description:'اصلاح توسط کاربر دیگر'});record=updated.data;
 check(!!record.edited_at,'edited badge metadata');
 await editor.call('update',{...payload,id:record.id,lock_version:1},409);
 await admin.call('delete',{id:1},409,'/emcore_api/emcore_mines.php');
 for(const date of ['1404/12/30','1405/07/31','1499/01/01',''])await admin.call('create',{...payload,request_id:rid(),executed_on_fa:date},422);
 await admin.call('create',{...payload,request_id:rid(),description:'م'.repeat(5001)},422);
 await admin.call('create',{...payload,request_id:rid(),category_id:999999},422);
 await reader.call('category_create',{title:'دستهٔ غیرمجاز'},403);
 const category=(await creator.call('category_create',{title:'دستهٔ تست',sort_order:40,is_active:1})).data;
 await admin.call('category_create',{title:' پيگيري  گمانه ها ',sort_order:0,is_active:1},409);
 const catOld=settings.categories[0];
 const disabled=(await editor.call('category_update',{id:1,lock_version:catOld.lock_version,title:catOld.title,sort_order:10,is_active:0})).data;
 await admin.call('create',{...payload,request_id:rid()},422);
 record=(await editor.call('update',{...payload,id:record.id,lock_version:record.lock_version})).data;
 check(Number(record.category_id)===1,'inactive current category retained on edit');
 await editor.call('category_update',{id:1,lock_version:disabled.lock_version,title:catOld.title,sort_order:10,is_active:1});
 const rec2=(await admin.call('create',{...payload,request_id:rid(),category_id:category.id} ,201)).data;
 await reader.call('upload',upload(rec2),403);await editor.call('upload',upload(rec2),403);
 await admin.call('upload',upload(rec2,'report.php'),422);
 await admin.call('upload',upload(rec2,'report.pdf',Buffer.from('not a PDF')),422);
 await admin.call('upload',upload(rec2,'report.pdf',Buffer.alloc(20*1024*1024+1)),422);
 const uploadId=rid();const first=(await creator.call('upload',upload(rec2,'report.pdf',pdf,uploadId),201));
 check(!first.data.storage_path && !first.data.sha256,'private storage metadata withheld');
 const again=await creator.call('upload',upload(rec2,'report.pdf',pdf,uploadId));check(again.replayed && again.data.id===first.data.id,'upload replay accepted with old lock version');
 await creator.call('upload',upload(rec2,'other.pdf',pdf,uploadId),409);
 await creator.call('upload',upload(rec2),409);
 let fileRecord=(await reader.call('get',{mine_id:1,id:rec2.id})).data;
 for(let i=1;i<10;i++){
  const result=await creator.call('upload',upload(fileRecord,'report-'+i+'.pdf'),201);fileRecord.lock_version=result.lock_version;
 }
 await creator.call('upload',upload(fileRecord),422);
 const downloaded=await reader.call('download',{mine_id:1,id:rec2.id,file_id:first.data.id});check(downloaded.startsWith('%PDF-'),'authenticated download');
 await reader.call('download',{mine_id:2,id:rec2.id,file_id:first.data.id},404);
 await client('outsider').call('download',{mine_id:1,id:rec2.id,file_id:first.data.id},403);
 await creator.call('delete_file',{mine_id:1,id:rec2.id,file_id:first.data.id,lock_version:fileRecord.lock_version},403);
 await deleter.call('delete_file',{mine_id:1,id:rec2.id,file_id:first.data.id,lock_version:fileRecord.lock_version});
 await reader.call('download',{mine_id:1,id:rec2.id,file_id:first.data.id},404);
 fileRecord=(await reader.call('get',{mine_id:1,id:rec2.id})).data;
 await deleter.call('delete',{mine_id:1,id:rec2.id,lock_version:fileRecord.lock_version});
 await reader.call('download',{mine_id:1,id:rec2.id,file_id:first.data.id+1},404);
 const fresh=(await admin.call('create',{...payload,request_id:rid()},201)).data;
 await admin.call('',{enabled:1},200,'/fixture/audit-failure');
 await admin.call('upload',upload(fresh),500);
 await admin.call('create',{...payload,request_id:rid()},500);
 await admin.call('',{enabled:0},200,'/fixture/audit-failure');
 const rollback=(await reader.call('get',{mine_id:1,id:fresh.id})).data;
 check(rollback.files.length===0 && rollback.lock_version===fresh.lock_version,'audit failure rolls back upload and version');
 for(let i=0;i<28;i++)await admin.call('create',{...payload,request_id:rid(),description:'سابقهٔ صفحه‌بندی '+i},201);
 const page1=await reader.call('list',{mine_id:1,category_id:1});const page2=await reader.call('list',{mine_id:1,category_id:1,offset:page1.next_offset});
 check(page1.data.length===25 && page1.has_more,'page size and next cursor');
 check(!page1.data.some(a=>page2.data.some(b=>b.id===a.id)) && page2.data.length>0,'pages do not overlap');
 await admin.call('delete',{id:3},200,'/emcore_api/emcore_mines.php');
 console.log(`Mine history integration: ${checks} checks passed (real PHP/database/HTTP).`);
})().catch(e=>{console.error(e);process.exitCode=1;});
