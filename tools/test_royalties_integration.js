'use strict';
const assert = require('node:assert/strict');
// Run against the disposable fixture, never against a deployed panel.
const endpoint = 'http://127.0.0.1:33468/emcore_api/emcore_royalties.php';

const sessions = new Map();
async function call(actor, action, payload = {}, expected = 200, csrf = true, url = endpoint) {
    const session = sessions.get(actor) || {};
    const body = payload instanceof FormData ? payload : new URLSearchParams(payload);
    body.set('action', action);
    const response = await fetch(url, {
        method: 'POST',
        headers: {'X-Royalties-Fixture-Actor': actor, ...(session.cookie ? {Cookie: session.cookie} : {}),
            ...(csrf && session.token ? {'X-CSRF-Token': session.token} : {})},
        body
    });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    assert.equal(result.success, expected < 300);
    if (response.headers.get('set-cookie')) session.cookie = response.headers.get('set-cookie').split(';')[0];
    if (result.csrf_token) session.token = result.csrf_token;
    sessions.set(actor, session);
    return result;
}

async function state(flags = {}) {
    const response = await fetch('http://127.0.0.1:33468/fixture/state', {
        method: 'POST', body: new URLSearchParams(flags)
    });
    assert.equal(response.status, 200);
    return response.json();
}

(async () => {
    const editor = await call('editor', 'lookups');
    assert.deepEqual(editor.permissions, {can_create: 1, can_read: 1, can_update: 1, can_delete: 1});
    assert.equal(typeof editor.csrf_token, 'string');
    assert.deepEqual(editor.data.mines.map(mine => Number(mine.id)).sort(), [1, 2, 4]);
    assert.deepEqual(Object.keys(editor.data.mines[0]).sort(), ['alias_name', 'cadastre_code', 'id', 'mine_name']);
    const reader = await call('reader', 'lookups');
    assert.deepEqual(reader.permissions, {can_create: 0, can_read: 1, can_update: 0, can_delete: 0});
    assert.deepEqual(reader.data.mines, editor.data.mines);
    const first = (await call('reader', 'get_mine', {mine_id: 1})).data;
    const second = (await call('reader', 'get_mine', {mine_id: 2})).data;
    assert.equal(first.mine_name, second.mine_name);
    assert.equal(first.cadastre_code, '0211302');
    assert.equal(second.cadastre_code, '211303');
    assert.equal((await call('reader', 'get_mine', {mine_id: 4})).data.cadastre_code, null);
    for (const id of [3, 999]) await call('reader', 'get_mine', {mine_id: id}, 404);
    for (const id of ['', -1, '1.5', 'abc']) await call('reader', 'get_mine', {mine_id: id}, 422);
    for (const actor of ['mines_only', 'write_only']) {
        await call(actor, 'lookups', {}, 403);
        await call(actor, 'get_mine', {mine_id: 1}, 403);
    }
    for (const actor of ['inactive', 'anonymous']) await call(actor, 'lookups', {}, 401);
    await call('editor', 'create', {mine_id: 1}, 400);
    const getResponse = await fetch(endpoint);
    assert.equal(getResponse.status, 405);
    console.log('Royalties API: independent permissions, active mines, same names, exact codes, invalid IDs and read-only actions passed.');
    const large = '18446744073709551614';
    const mine_id = 1;
    const lookup = (action, data = {}, expected = 200, actor = 'editor') => call(actor, action, {mine_id, ...data}, expected);
    const payload = {mine_id, letter_id: '879', description: 'نامه پرداخت آزمایشی'};
    await lookup('letter_registries');
    await lookup('letter_organizations', {term: 'شرق'});
    const results = (await lookup('letter_browse', {term: 'IN-120'})).data.items;
    assert.deepEqual(results.map(item => item.id), ['879', large]);
    assert.notEqual(results[0].registry_name, results[1].registry_name);
    await lookup('letter_browse', {mine_id: 3}, 404);
    await lookup('letter_browse', {}, 403, 'mines_only');
    await call('editor', 'payment_create', payload, 403, false);
    await call('reader', 'payment_create', payload, 403);
    await lookup('payment_create', {letter_id: '', description: 'شرح'}, 422);
    await lookup('payment_create', {letter_id: '879', description: '  '}, 422);
    await lookup('payment_create', {letter_id: '999', description: 'شرح'}, 404);
    const firstPayment = (await call('editor', 'payment_create', payload, 201)).data;
    const same = await call('editor', 'payment_create', payload, 409);
    assert.match(same.error, /قبلاً/);
    const secondPayment = (await lookup('payment_create', {letter_id: large, description: 'نامه هم شماره'}, 201)).data;
    const restricted = (await lookup('payment_create', {letter_id: '880', description: 'توضیح محلی'}, 201)).data;
    const minesEndpoint = endpoint.replace('emcore_royalties.php', 'emcore_mines.php');
    await call('mines_only', 'list', {}, 200, true, minesEndpoint);
    await call('mines_only', 'delete', {id: 1}, 409, true, minesEndpoint);
    const readList = (await lookup('payment_list', {}, 200, 'reader')).data.items;
    assert.equal(readList.length, 3);
    assert.equal(readList.find(row => row.id === secondPayment.id).letter.id, large);
    const hidden = readList.find(row => row.id === restricted.id);
    assert.equal(hidden.letter, null);
    assert.equal(hidden.letter_status, 'restricted');
    assert.equal(hidden.description, 'توضیح محلی');
    assert.ok(!JSON.stringify(hidden).includes('880'));
    assert.equal((await lookup('payment_list', {mine_id: 2})).data.items.length, 0);
    await lookup('letter_browse', {mine_id: 2, id: firstPayment.id}, 404);
    const edit = {id: firstPayment.id, lock_version: 1, description: 'شرح اصلاح‌شده'};
    await lookup('payment_update', {...edit, mine_id: 2}, 404);
    await lookup('payment_update', edit, 403, 'reader');
    await lookup('payment_update', {...edit, letter_id: large}, 409);
    const updated = (await lookup('payment_update', edit)).data;
    assert.equal(updated.lock_version, 2);
    await lookup('payment_update', edit, 409);
    await lookup('payment_delete', {id: firstPayment.id, lock_version: 1}, 409);
    await lookup('payment_delete', {id: firstPayment.id, lock_version: 2, mine_id: 2}, 404);
    await state({revoke_letter: 1});
    assert.equal((await lookup('payment_list')).data.items.find(row => row.id === restricted.id).letter_status, 'restricted');
    await lookup('payment_update', {id: firstPayment.id, lock_version: 2, description: 'رد تغییر', letter_id: '880'}, 404);
    await state({fail_letters: 1});
    const offline = (await lookup('payment_list')).data;
    assert.equal(offline.correspondence_available, false);
    assert.ok(offline.items.every(row => row.letter === null && row.letter_status === 'unavailable'));
    await lookup('letter_browse', {}, 503);
    await lookup('payment_create', {mine_id: 2, letter_id: '879', description: 'آفلاین'}, 503);
    await lookup('payment_delete', {id: firstPayment.id, lock_version: 2}, 503);
    await lookup('payment_update', {id: firstPayment.id, lock_version: 2, description: 'ویرایش بدون تغییر نامه'});
    await state({fail_letters: 0, revoke_letter: 0, fail_audit: 1});
    await lookup('payment_create', {mine_id: 2, letter_id: '879', description: 'ثبت با خطای ممیزی'}, 500);
    assert.equal((await lookup('payment_list', {mine_id: 2})).data.items.length, 0);
    await lookup('payment_update', {id: firstPayment.id, lock_version: 3, description: 'ویرایش با خطای ممیزی'}, 500);
    assert.equal((await lookup('payment_list')).data.items.find(row => row.id === firstPayment.id).description,
        'ویرایش بدون تغییر نامه');
    await lookup('payment_delete', {id: secondPayment.id, lock_version: 1}, 500);
    assert.ok((await lookup('payment_list')).data.items.some(row => row.id === secondPayment.id));
    await state({fail_audit: 0});
    await lookup('payment_delete', {id: secondPayment.id, lock_version: 1});
    const replacement = (await lookup('payment_update', {id: firstPayment.id, lock_version: 3,
        description: 'نامه جایگزین', letter_id: large})).data;
    assert.equal(replacement.lock_version, 4);
    const journal = (await state()).audit.filter(row => row.entity_type === 'royalty_payment_letter');
    const replacementAudit = journal.find(row => row.entity_id === firstPayment.id && row.action === 'update' &&
        JSON.parse(row.after_data).lock_version === 4);
    assert.equal(String(JSON.parse(replacementAudit.before_data).letter_id), '879');
    assert.equal(String(JSON.parse(replacementAudit.after_data).letter_id), large);
    const deletionAudit = journal.find(row => row.entity_id === secondPayment.id && row.action === 'delete');
    assert.equal(String(JSON.parse(deletionAudit.before_data).letter_id), large);
    assert.equal(deletionAudit.after_data, null);
    // Two independent sessions submit the same version; a lost update must be impossible.
    async function raceSession() {
        const headers = {'X-Royalties-Fixture-Actor': 'editor'};
        const login = await fetch(endpoint, {method: 'POST', headers, body: new URLSearchParams({action: 'lookups'})});
        assert.equal(login.status, 200);
        const data = await login.json();
        return {...headers, Cookie: login.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': data.csrf_token};
    }
    const raceHeaders = await Promise.all([raceSession(), raceSession()]);
    const races = await Promise.all(raceHeaders.map((headers, index) => fetch(endpoint, {
        method: 'POST', headers,
        body: new URLSearchParams({action: 'payment_update', mine_id, id: firstPayment.id,
            lock_version: 4, description: 'رقابت ' + index})
    })));
    assert.deepEqual(races.map(response => response.status).sort(), [200, 409]);
    const winningRow = (await lookup('payment_list')).data.items.find(row => row.id === firstPayment.id);
    assert.equal(winningRow.lock_version, 5);
    await lookup('payment_delete', {id: firstPayment.id, lock_version: 5});
    await lookup('payment_delete', {id: restricted.id, lock_version: 1});
    assert.equal((await lookup('payment_list')).data.items.length, 0);
    console.log('Royalties payments API: letter scope, duplicate, large IDs, CSRF, version, outage, audit rollback and replacement passed.');

    const sampleDetail = {mineral_name: 'مگنتیت (غیرپلاسری)', mineral_type: '',
        nominal_extraction: '۱۰٬۰۰۰', actual_extraction: '۰', considered_extraction: '۵٬۸۶۳',
        over_extraction: '0', over_extraction_damage: '0', actual_five_months: '0',
        base_price: '۲٬۱۳۳٬۲۵۰', royalty_amount: '۱۲٬۵۰۷٬۲۴۴٬۷۵۰'};
    const sample = {performance_year: '۱۴۰۴', period_start_fa: '۱۴۰۴/۰۱/۰۱',
        period_end_fa: '۱۴۰۴/۱۲/۲۹', notice_number: '۹۳۸۶۶۸۷', notice_date_fa: '۱۴۰۵/۰۹/۱۲',
        royalty_amount: '۱۲٬۵۰۷٬۲۴۴٬۷۵۰', prior_debt: '۴۱٬۰۸۴٬۱۳۱٬۳۷۵',
        announced_balance: '۴۸٬۷۲۹٬۳۷۶٬۱۲۵', details: JSON.stringify([sampleDetail])};
    await call('editor', 'assessment_create', {mine_id, ...sample}, 403, false);
    await lookup('assessment_create', sample, 403, 'reader');
    await lookup('assessment_list', {}, 403, 'mines_only');
    for (const invalid of [{performance_year: '2026'}, {royalty_amount: ''}, {royalty_amount: '12,34'},
        {royalty_amount: '1.2345678'}, {royalty_amount: '100000000000000000000'}, {royalty_amount:'1.2,3'}, {period_start_fa:'1404/12/30'},
        {period_end_fa:'1403/12/29'}, {notice_date_fa:'1405/07/31'}, {details:'{}'},
        {details:JSON.stringify([{mineral_name:''}])}, {details:JSON.stringify([{mineral_name:'سنگ', actual_extraction:'-1'}])},
        {details:JSON.stringify([{mineral_name:'سنگ', considered_extraction:'1.2345'}])}]) {
        await lookup('assessment_create', {...sample, ...invalid}, 422);
    }
    const assessment = (await lookup('assessment_create', sample, 201)).data;
    const yearRow = (await lookup('assessment_list')).data.items[0];
    assert.equal(yearRow.performance_year, 1404);
    assert.equal(yearRow.notice_date_fa, '1405/09/12');
    assert.equal(yearRow.royalty_amount, '12507244750');
    assert.equal(yearRow.prior_debt, '41084131375');
    assert.equal(yearRow.announced_balance, '48729376125');
    assert.equal(yearRow.letter_status, 'none');
    assert.equal(yearRow.details[0].considered_extraction, '5863.000');
    assert.equal(yearRow.details[0].actual_extraction, '0.000');
    assert.equal(yearRow.details[0].base_price, '2133250');
    assert.equal(yearRow.details[0].mineral_type, null);
    assert.equal((await lookup('payment_list')).data.items.length, 0, 'assessment does not create payments');
    await lookup('assessment_create', sample, 409);
    await call('mines_only', 'delete', {id: 1}, 409, true, minesEndpoint);
    const differentMine = (await lookup('assessment_create', {mine_id:2, performance_year:'1404',
        royalty_amount:'۰'}, 201)).data;
    const otherRow = (await lookup('assessment_list', {mine_id:2})).data.items[0];
    assert.equal(otherRow.royalty_amount, '0');
    assert.equal(otherRow.prior_debt, null);
    assert.deepEqual(otherRow.details, []);
    const decimalAnnual = (await lookup('assessment_update', {mine_id:2,id:differentMine.id,lock_version:1,
        performance_year:'1404',royalty_amount:'۱۲٬۳۴۵٫۱۲۳۴۵۶',prior_debt:'-٫۵',announced_balance:'90071992547409930001.000001',
        details:JSON.stringify([{mineral_name:'سنگ',base_price:'۲٬۰۰۰٫۵',over_extraction_damage:'۰٫۲۵',royalty_amount:'123.456789'}])})).data;
    const decimalAnnualRow = (await lookup('assessment_list',{mine_id:2})).data.items[0];
    assert.equal(decimalAnnualRow.royalty_amount,'12345.123456');
    assert.equal(decimalAnnualRow.prior_debt,'-0.5');
    assert.equal(decimalAnnualRow.announced_balance,'90071992547409930001.000001');
    assert.equal(decimalAnnualRow.details[0].base_price,'2000.5');
    assert.equal(decimalAnnualRow.details[0].over_extraction_damage,'0.25');
    assert.equal(decimalAnnualRow.details[0].royalty_amount,'123.456789');
    await lookup('letter_browse', {letter_scope:'assessment', assessment_id:assessment.id, mine_id:2}, 404);
    await lookup('letter_browse', {letter_scope:'assessment', id:assessment.id}, 422);
    const browserLetters = (await lookup('letter_browse', {letter_scope:'assessment', assessment_id:assessment.id})).data.items;
    assert.ok(browserLetters.some(row => row.id === '880'));
    const assessmentEdit = {id:assessment.id, lock_version:1, ...sample};
    await lookup('assessment_update', {...assessmentEdit, mine_id:2}, 404);
    await lookup('assessment_update', assessmentEdit, 403, 'reader');
    await lookup('assessment_update', {...assessmentEdit, letter_id:'999'}, 404);
    const secondDetail = {mineral_name:'هماتیت', actual_extraction:'۱٬۲۳۴٫۵۶۷',
        royalty_amount:'90071992547409930001'};
    const linked = (await lookup('assessment_update', {...assessmentEdit, letter_id:'880',
        details:JSON.stringify([sampleDetail, secondDetail])})).data;
    assert.equal(linked.lock_version, 2);
    const linkedRow = (await lookup('assessment_list')).data.items[0];
    assert.equal(linkedRow.details.length, 2);
    assert.equal(linkedRow.details[1].actual_extraction, '1234.567');
    assert.equal(linkedRow.details[1].royalty_amount, '90071992547409930001');
    assert.equal(linkedRow.royalty_amount, '12507244750', 'reported annual amount is preserved');
    assert.equal(linkedRow.letter.id, '880');
    await lookup('assessment_update', assessmentEdit, 409);
    const readerRow = (await lookup('assessment_list', {}, 200, 'reader')).data.items[0];
    assert.equal(readerRow.letter_status, 'restricted');
    assert.equal(readerRow.letter, null);
    assert.equal(readerRow.letter_id, undefined);
    await state({revoke_letter:1});
    assert.equal((await lookup('assessment_list')).data.items[0].letter_status, 'restricted');
    await state({revoke_letter:0, fail_letters:1});
    const offlineAssessment = (await lookup('assessment_list')).data.items[0];
    assert.equal(offlineAssessment.letter_status, 'unavailable');
    assert.equal(offlineAssessment.royalty_amount, '12507244750');
    await lookup('assessment_update', {...assessmentEdit, lock_version:2, letter_id:large}, 503);
    await lookup('assessment_update', {...assessmentEdit, lock_version:2, letter_id:''}, 503);
    const {details: ignored, ...withoutDetails} = assessmentEdit;
    await lookup('assessment_update', {...withoutDetails, lock_version:2});
    assert.equal((await lookup('assessment_list')).data.items[0].details.length, 2);
    await lookup('assessment_create', {performance_year:'1403', royalty_amount:'0'}, 201);
    await state({fail_letters:0, fail_audit:1});
    await lookup('assessment_update', {...assessmentEdit, lock_version:3, details:'[]'}, 500);
    await lookup('assessment_delete', {id:assessment.id, lock_version:3}, 500);
    assert.equal((await lookup('assessment_list')).data.items.find(row => row.id === assessment.id).details.length, 2);
    await state({fail_audit:0});
    await lookup('assessment_update', {...withoutDetails, lock_version:3, letter_id:large});
    assert.equal((await lookup('assessment_list')).data.items[0].letter.id, large);
    await lookup('assessment_update', {...withoutDetails, lock_version:4, letter_id:'', details:'[]'});
    const unlinked = (await lookup('assessment_list')).data.items[0];
    assert.equal(unlinked.letter_status, 'none');
    assert.deepEqual(unlinked.details, []);
    const annualJournal = (await state()).audit.filter(row=>row.entity_type === 'royalty_assessment' && row.entity_id === assessment.id);
    const replacementAnnual = annualJournal.find(row=> row.action==='update' && JSON.parse(row.after_data).lock_version===4);
    assert.equal(String(JSON.parse(replacementAnnual.before_data).letter_id), '880');
    assert.equal(String(JSON.parse(replacementAnnual.after_data).letter_id), large);
    assert.equal(JSON.parse(replacementAnnual.after_data).details.length, 2);
    assert.equal(JSON.parse(annualJournal.at(-1).after_data).letter_id, null);
    const annualRaceHeaders = await Promise.all([raceSession(), raceSession()]);
    const annualRace = await Promise.all(annualRaceHeaders.map(headers => fetch(endpoint, {method:'POST', headers,
        body:new URLSearchParams({action:'assessment_create', mine_id, performance_year:'1402', royalty_amount:'0'})})));
    assert.deepEqual(annualRace.map(response=>response.status).sort(), [201,409]);
    const allYears = (await lookup('assessment_list')).data.items;
    assert.deepEqual(allYears.map(row=>row.performance_year), [1404,1403,1402]);
    for (const row of allYears) await lookup('assessment_delete', {id:row.id, lock_version:row.lock_version});
    await lookup('assessment_delete', {mine_id:2, id:differentMine.id, lock_version:decimalAnnual.lock_version});
    assert.equal((await lookup('assessment_list')).data.items.length, 0);
    console.log('Annual assessments: sample, exact decimals, details, unique year, access, optional letters, outage, audit rollback and concurrent create passed.');

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=', 'base64');
    const replacementPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const month = {mine_id, observation_year:'۱۴۰۵', observation_month:'۰۹', payable_balance:'۰'};
    function upload(fields, bytes = png, filename = 'تصویر کاداستر.png', type = 'image/png') {
        const form = new FormData();
        for (const [key,value] of Object.entries(fields)) form.set(key, String(value));
        if (bytes !== null) form.set('file', new Blob([bytes], {type}), filename);
        return form;
    }
    async function image(actor, fields, expected = 200, download = false) {
        const session = sessions.get(actor) || {};
        const response = await fetch(endpoint, {method:'POST',
            headers:{'X-Royalties-Fixture-Actor':actor, ...(session.cookie?{Cookie:session.cookie}:{})},
            body:new URLSearchParams({action:download?'cadastre_download':'cadastre_image',...fields})});
        assert.equal(response.status, expected);
        if (expected !== 200) return response.json();
        assert.match(response.headers.get('content-type'), /^image\/png/);
        assert.match(response.headers.get('content-disposition'), download ? /^attachment/ : /^inline/);
        return Buffer.from(await response.arrayBuffer());
    }
    await call('editor', 'cadastre_create', month, 422);
    await call('editor', 'cadastre_create', upload(month), 403, false);
    await call('reader', 'cadastre_create', upload(month), 403);
    await call('mines_only', 'cadastre_list', {mine_id}, 403);
    for (const invalid of [{payable_balance:''}, {payable_balance:'12,34'}, {payable_balance:'0.1234567'}, {observation_month:'13'},
        {observation_year:'2026'}, {notice_date_fa:'1405/07/31'}]) {
        await call('editor','cadastre_create',upload({...month,...invalid}),422);
    }
    await call('editor','cadastre_create',upload(month,Buffer.from('%PDF-1.4'),'fake.png'),422);
    await call('editor','cadastre_create',upload(month,png,'fake.pdf'),422);
    await call('editor','cadastre_create',upload(month,png.subarray(0,png.length-12)),422);
    await call('editor','cadastre_create',upload(month,Buffer.concat([png,Buffer.alloc(1048576)])),422);
    const fileCountBefore = (await state()).file_count;
    const zero = (await call('editor','cadastre_create',upload(month),201)).data;
    const zeroList = (await lookup('cadastre_list')).data;
    assert.equal(zeroList.storage_ready, true);
    assert.equal(zeroList.max_upload_bytes, 1048576);
    assert.equal(zeroList.items[0].payable_balance, '0');
    assert.equal(zeroList.items[0].confirmed_payments, null);
    assert.equal(zeroList.items[0].notice_date_fa, null);
    assert.equal(zeroList.items[0].original_filename, 'تصویر کاداستر.png');
    assert.equal(zeroList.items[0].storage_path, undefined);
    assert.equal((await state()).file_count, fileCountBefore+1);
    assert.deepEqual(await image('reader',{mine_id,id:zero.id},200,true),png);
    await image('reader',{mine_id:2,id:zero.id},404);
    await image('mines_only',{mine_id,id:zero.id},403);
    await image('anonymous',{mine_id,id:zero.id},401);
    const duplicateMonth = await call('editor','cadastre_create',upload(month),409);
    assert.equal(duplicateMonth.details.existing_id,zero.id);
    assert.equal((await state()).file_count,fileCountBefore+1);
    const allAmounts = {...month, observation_month:'۱۰', notice_number:'۴۷۷۱۴۱۷', notice_date_fa:'۱۴۰۳/۱۲/۱۸',
        notified_royalty_amount:'۱۶٬۰۲۳٬۵۰۰٬۰۰۰', extraction_damage:'۰', discount_amount:'۰',
        current_year_royalty:'۰٫۵', prior_years_debt:'۲۸٬۴۳۰٬۶۰۰٬۰۰۰', late_penalties:'۱۵٬۴۶۲٬۵۴۷٬۵۱۹',
        confirmed_payments:'۴٬۸۶۲٬۰۰۰٬۰۰۰٫۱۲۳۴۵۶', payable_balance:'۳۹٬۰۳۱٬۱۴۷٬۵۱۹٫۲۵'};
    const secondMonth = (await call('editor','cadastre_create',upload(allAmounts),201)).data;
    const repeated = (await call('editor','cadastre_create',upload({...allAmounts,observation_month:'۱۱'}),201)).data;
    const otherMineMonth = (await call('editor','cadastre_create',upload({...month,mine_id:2}),201)).data;
    const monthlyList = (await lookup('cadastre_list')).data.items;
    assert.deepEqual(monthlyList.map(row=>Number(row.observation_month)),[11,10,9]);
    assert.equal(monthlyList[0].payable_balance,monthlyList[1].payable_balance);
    assert.equal(monthlyList[0].payable_balance,'39031147519.25');
    assert.equal(monthlyList[1].notice_date_fa,'1403/12/18');
    assert.equal(monthlyList[1].confirmed_payments,'4862000000.123456');
    assert.equal(monthlyList[1].current_year_royalty,'0.5');
    assert.equal(monthlyList[1].discount_amount,'0');
    await call('mines_only','delete',{id:1},409,true,minesEndpoint);
    await call('editor','cadastre_update',{...month,mine_id:2,id:zero.id,lock_version:1},404);
    await call('reader','cadastre_update',{...month,id:zero.id,lock_version:1},403);
    await call('editor','cadastre_update',{...month,id:zero.id,lock_version:1,observation_month:'10'},409);
    const monthlyEdit = {...month,id:zero.id,lock_version:1,payable_balance:'90071992547409930001.123456'};
    await call('editor','cadastre_update',monthlyEdit);
    assert.deepEqual(await image('reader',{mine_id,id:zero.id}),png);
    await call('editor','cadastre_update',monthlyEdit,409);
    await image('reader',{mine_id,id:zero.id,lock_version:1},409);
    const version2 = {...monthlyEdit,lock_version:2,payable_balance:'۴٬۰۰۰'};
    await call('editor','cadastre_update',upload(version2,Buffer.from('bad')),422);
    assert.deepEqual(await image('reader',{mine_id,id:zero.id}),png);
    await state({fail_audit:1});
    const beforeRollback = (await state()).file_count;
    await call('editor','cadastre_update',upload(version2,replacementPng,'تصویر جدید.png'),500);
    const afterRollback = (await lookup('cadastre_list')).data.items.find(row=>row.id===zero.id);
    assert.equal(afterRollback.payable_balance,'90071992547409930001.123456');
    assert.equal(afterRollback.lock_version,2);
    assert.equal(afterRollback.original_filename,'تصویر کاداستر.png');
    assert.deepEqual(await image('reader',{mine_id,id:zero.id}),png);
    assert.equal((await state()).file_count,beforeRollback);
    await call('editor','cadastre_create',upload({...month,observation_month:'12'}),500);
    assert.equal((await state()).file_count,beforeRollback);
    await call('editor','cadastre_delete',{mine_id,id:zero.id,lock_version:2},500);
    await state({fail_audit:0,fail_storage:1});
    const offlineCadastre = (await lookup('cadastre_list')).data;
    assert.equal(offlineCadastre.storage_ready,false);
    assert.equal(offlineCadastre.items.find(row=>row.id===zero.id).payable_balance,'90071992547409930001.123456');
    await image('reader',{mine_id,id:zero.id},503);
    await call('editor','cadastre_update',upload(version2,replacementPng),503);
    await call('editor','cadastre_update',version2);
    await state({fail_storage:0});
    assert.deepEqual(await image('reader',{mine_id,id:zero.id}),png);
    await call('editor','cadastre_update',upload({...version2,lock_version:3},replacementPng,'تصویر جدید.png'));
    assert.deepEqual(await image('reader',{mine_id,id:zero.id}),replacementPng);
    assert.equal((await state()).file_count,beforeRollback+1);
    const auditCadastre = (await state()).audit.filter(row=>row.entity_type==='royalty_cadastre_snapshot'&&row.entity_id===zero.id);
    const lastImageAudit = auditCadastre.at(-1);
    assert.notEqual(JSON.parse(lastImageAudit.before_data).sha256,JSON.parse(lastImageAudit.after_data).sha256);
    const monthlyRaceHeaders = await Promise.all([raceSession(),raceSession()]);
    const raceMonth = await Promise.all(monthlyRaceHeaders.map(headers=>{
        const body = upload({...month,observation_month:'12'});
        body.set('action','cadastre_create');
        return fetch(endpoint,{method:'POST',headers,body});
    }));
    assert.deepEqual(raceMonth.map(response=>response.status).sort(),[201,409]);
    const cadastreRows = (await lookup('cadastre_list')).data.items;
    assert.equal(cadastreRows.length,4);
    for (const row of cadastreRows) await lookup('cadastre_delete',{id:row.id,lock_version:row.lock_version});
    await lookup('cadastre_delete',{mine_id:2,id:otherMineMonth.id,lock_version:1});
    await image('reader',{mine_id,id:zero.id},404);
    assert.equal((await lookup('cadastre_list')).data.items.length,0);
    console.log('Monthly cadastre: zero, optional amounts, duplicate period, secured images, upload validation, storage outage, replacement rollback, concurrent create and audit passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
