'use strict';
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const fs = require('node:fs');
const base = 'http://127.0.0.1:33418';
const url = base + '/emcore_api/emcore_contracts.php';
const request = () => randomBytes(16).toString('hex');
const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
const sessions = new Map();
let checks = 0;

async function call(action, payload = {}, options = {}) {
    const actor = options.actor || 'admin';
    const session = sessions.get(actor) || {};
    const data = new FormData();
    data.append('action',action);
    data.append('payload',JSON.stringify(payload));
    if (options.file) data.append('file',new Blob([options.file],{type:'application/pdf'}),'fixture.pdf');
    const headers = {'X-Contract-Fixture-Actor':actor};
    if (session.cookie) headers.Cookie=session.cookie;
    if (session.token && !options.noCsrf) headers['X-CSRF-Token']=session.token;
    const response = await fetch(url,{method:'POST',body:data,headers});
    const cookie = response.headers.get('set-cookie');
    if (cookie) session.cookie=cookie.split(';')[0];
    sessions.set(actor,session);
    const raw = response.headers.get('content-type')?.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer());
    assert.equal(response.status,options.status || 200, action + ': ' + (Buffer.isBuffer(raw)?'binary':JSON.stringify(raw)));
    checks++;
    if (raw.csrf_token) session.token=raw.csrf_token;
    return raw.data ?? raw;
}
const change = (action,input,options) => call(action,{request_id:request(),...input},options);

async function main() {
    await call('lookups',{}, {actor:'none',status:401});
    await call('lookups',{}, {actor:'outsider',status:403});
    await call('lookups',{}, {actor:'reader'});
    const lookups = await call('lookups');
    await change('create',{title:'Blocked'},{actor:'reader',status:403});
    await change('create',{title:'Blocked'},{noCsrf:true,status:403});
    const officialNumber='CT-TEST-'+request().slice(0,8);
    const invalidTitle='شرکت نامعتبر '+officialNumber;
    await change('create',{title:invalidTitle},{status:422});
    for (const own_company_id of ['3','4','99999']) {
        await change('create',{title:invalidTitle,own_company_id},{status:422});
    }
    assert.equal((await call('list',{search:invalidTitle})).total,0);
    const ownCompany=lookups.companies.find(company=>company.id==='1');
    const body={title:'=HYPERLINK("unsafe") قرارداد آزمون',request_id:request(),official_number:officialNumber+'/۱۲۳',own_company_id:ownCompany.id};
    let contract=await call('create',body);
    const id=contract.id;
    assert.match(id,/^\d+$/);
    assert.equal((await call('create',body)).id,id);
    const parties=(await call('get',{contract_id:id})).parties;
    assert.equal(parties.length,1);
    assert.deepEqual([parties[0].kind,parties[0].side,parties[0].reference_id,parties[0].name],
        ['company','ours',ownCompany.id,ownCompany.name]);
    assert.deepEqual((await call('list',{search:contract.code})).items[0].own_companies,[{id:ownCompany.id,name:ownCompany.name}]);
    await call('create',{...body,title:'Other'},{status:409});
    const second=await change('create',{title:'پروندهٔ دوم',own_company_id:'2'});
    const fields={contract_id:id,lock_version:contract.lock_version};
    contract=await change('update',{...fields,starts_fa:'۱۴۰۲/۰۱/۰۱',ends_fa:'۱۴۰۲/۰۲/۰۱',legal_status:'active'});
    assert.equal(contract.time_status,'expired'); assert.equal(contract.legal_status,'active');
    await change('update',{...fields,title:'Stale'},{status:409});
    await change('update',{contract_id:id,lock_version:contract.lock_version,ends_fa:'۱۴۰۲/۱۲/۳۰'},{status:422});
    const category=await change('category_create',{title:'آزمون اقدام',contract_id:id});
    await change('category_create',{title:'آزمون‌اقدام',contract_id:id},{status:409});
    await change('action_create',{contract_id:second.id,title:'Other case',category_id:category.id},{status:422});
    const action=await change('action_create',{contract_id:id,title:'پیگیری',category_id:category.id,owner_uid:lookups.actor_uid,due_fa:'۱۴۰۲/۰۱/۰۵'});
    assert.equal(action.due_on,'2023-03-25');
    const done={contract_id:id,id:action.id,lock_version:action.lock_version,result:'انجام شد',completed_fa:'۱۴۰۲/۰۲/۰۵',request_id:request()};
    const completed=await call('action_complete',done);
    assert.equal((await call('action_complete',done)).history.id,completed.history.id);
    const reopened=await change('action_reopen',{contract_id:id,id:action.id,lock_version:completed.action.lock_version,reason:'بازبینی',happened_fa:'۱۴۰۲/۰۲/۰۵'});
    assert.equal(reopened.status,'open');
    assert.equal((await call('history_list',{contract_id:id})).items.length,2);
    const doc=await change('document_create',{contract_id:id,title:'سند آزمون',role_code:'main'});
    const upload={contract_id:id,document_id:doc.id,lock_version:doc.lock_version,request_id:request()};
    await call('upload',upload,{file:Buffer.from('not a PDF'),status:422});
    await fetch(base+'/fixture/audit-failure',{method:'POST',body:new URLSearchParams({enabled:'1'})});
    await call('upload',upload,{file:pdf,status:500});
    await fetch(base+'/fixture/audit-failure',{method:'POST',body:new URLSearchParams({enabled:'0'})});
    assert.equal((await call('version_list',{contract_id:id,document_id:doc.id})).items.length,0);
    const uploaded=await call('upload',upload,{file:pdf});
    assert.equal((await call('upload',upload,{file:pdf})).version.id,uploaded.version.id);
    const version=uploaded.version.id;
    await call('download',{contract_id:second.id,version_id:version},{status:404});
    assert.deepEqual(await call('download',{contract_id:id,version_id:version},{actor:'reader'}),pdf);
    const document=await change('set_current_version',{contract_id:id,document_id:doc.id,version_id:version,lock_version:uploaded.lock_version});
    await change('delete_version',{contract_id:id,document_id:doc.id,version_id:version,lock_version:document.lock_version,reason:'آزمون'},{status:409});
    await change('party_create',{contract_id:id,lock_version:contract.lock_version,side:'other',kind:'manual',name:'طرف آزمون'});
    contract=(await call('get',{contract_id:id})).contract;
    const keys=['official_number','signed_fa','starts_fa','ends_fa','notice_fa','amount','signature_status','parties'];
    const checksPayload=Object.fromEntries(keys.map(key=>[key,{outcome:(key==='parties'||(contract[key]&&contract[key]!=='unknown'))?'confirmed':'not_stated',locator:'صفحهٔ ۱'}]));
    const verification={contract_id:id,lock_version:contract.lock_version,basis_version_id:version,checks:checksPayload};
    await change('verify',{...verification,checks:{...checksPayload,amount:{outcome:'pending',locator:'صفحهٔ ۱'}}},{status:422});
    contract=await change('verify',verification);
    assert.equal(contract.review_status,'verified');
    assert.equal((await call('evidence_list',{contract_id:id})).items.length,keys.length);
    const amendment=await change('amendment_create',{contract_id:id,basis_version_id:version,effective_fa:'۱۴۰۲/۰۲/۱۰',description:'تمدید آزمون',
        proposed:{ends_fa:'۱۴۰۳/۰۲/۰۱',amount:'2000',currency:'IRR',amount_type:'fixed'}});
    const future=await change('amendment_create',{contract_id:id,basis_version_id:version,effective_fa:'۱۴۹۰/۰۲/۱۰',description:'تمدید آینده',proposed:{ends_fa:'۱۴۰۴/۰۲/۰۱'}});
    await change('amendment_apply',{contract_id:id,id:future.id,lock_version:future.lock_version,contract_version:contract.lock_version,confirmed:true},{status:409});
    const apply={contract_id:id,id:amendment.id,lock_version:amendment.lock_version,confirmed:true};
    await change('amendment_apply',{...apply,contract_version:contract.lock_version-1},{status:409});
    const applied=await change('amendment_apply',{...apply,contract_version:contract.lock_version});
    assert.equal(JSON.parse(applied.previous_values).ends_fa,'1402/02/01');
    contract=(await call('get',{contract_id:id})).contract;
    assert.equal(contract.amount,'2000.0000');
    const extra=await change('document_create',{contract_id:id,title:'مدرک قابل تفکیک',role_code:'attachment'});
    const preview=await call('structure_preview',{operation:'split',contract_id:id,document_ids:[extra.id]});
    const split=await change('split',{contract_id:id,document_ids:[extra.id],title:'تفکیک آزمون',revision:preview.revision,contract_version:preview.source.lock_version,confirmed:true});
    const splitCode='CTR-'+split.target_id.padStart(8,'0');
    assert.deepEqual((await call('list',{search:splitCode})).items[0].own_companies,[]);
    const seed=(await call('get',{contract_id:id})).contract;
    const mergePreview=await call('structure_preview',{operation:'merge',contract_id:split.target_id,target_id:id});
    await change('merge',{contract_id:split.target_id,target_id:id,revision:mergePreview.revision,
        contract_version:split.target.lock_version,target_version:seed.lock_version,confirmed:true,keep_target_values:true});
    assert.equal((await call('get',{contract_id:split.target_id})).contract.merged_into,id);
    assert.equal((await call('document_list',{contract_id:id})).items.length,2);
    assert.equal((await call('list',{search:officialNumber+'/123'},{actor:'reader'})).total,1);
    const xlsx=await call('export_list',{search:officialNumber});
    const zip=await call('export_case',{contract_id:id});
    assert.equal(xlsx.subarray(0,2).toString(),'PK');
    assert.equal(zip.subarray(0,2).toString(),'PK');
    if (process.env.EMCORE_CONTRACTS_TEST_OUTPUT) {
        fs.writeFileSync(process.env.EMCORE_CONTRACTS_TEST_OUTPUT+'/contracts-test.xlsx',xlsx);
        fs.writeFileSync(process.env.EMCORE_CONTRACTS_TEST_OUTPUT+'/contracts-test.zip',zip);
    }
    const dashboard=await call('dashboard');
    assert.ok(dashboard.deadlines.some(d=>d.kind==='action'&&d.item_id===action.id));
    console.log('Contracts HTTP fixture passed:',checks,'requests');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
