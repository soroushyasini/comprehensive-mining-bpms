'use strict';
const assert = require('node:assert/strict');
// Run against the disposable fixture, never against a deployed panel.
const endpoint = 'http://127.0.0.1:33468/emcore_api/emcore_royalties.php';

async function call(actor, action, payload = {}, expected = 200) {
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {'X-Royalties-Fixture-Actor': actor},
        body: new URLSearchParams({action, ...payload})
    });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    assert.equal(result.success, expected === 200);
    return result;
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
})().catch(error => { console.error(error); process.exitCode = 1; });
