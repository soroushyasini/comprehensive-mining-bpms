'use strict';
const assert = require('node:assert/strict');
// Run against the disposable fixture, never against a deployed panel.
const endpoint = 'http://127.0.0.1:33468/emcore_api/emcore_royalties.php';

const sessions = new Map();
async function call(actor, action, payload = {}, expected = 200, csrf = true, url = endpoint) {
    const session = sessions.get(actor) || {};
    const response = await fetch(url, {
        method: 'POST',
        headers: {'X-Royalties-Fixture-Actor': actor, ...(session.cookie ? {Cookie: session.cookie} : {}),
            ...(csrf && session.token ? {'X-CSRF-Token': session.token} : {})},
        body: new URLSearchParams({action, ...payload})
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
    const journal = (await state()).audit;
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
})().catch(error => { console.error(error); process.exitCode = 1; });
