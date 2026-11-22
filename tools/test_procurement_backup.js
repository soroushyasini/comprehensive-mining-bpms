'use strict';

// Run against the isolated procurement fixture, with the backup flag enabled.
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const base = 'http://127.0.0.1:33380';
const endpoint = '/emcore_api/emcore_procurement_notices.php';
const requestId = () => randomBytes(16).toString('hex');

function client(actor) {
    let cookie, csrf, source;
    return async (action, fields = {}, expected = 200, path = endpoint) => {
        const headers = { 'X-Emcore-Fixture-Actor': actor };
        if (cookie) headers.cookie = cookie;
        if (csrf) headers['X-CSRF-Token'] = csrf;
        const body = fields instanceof FormData ? fields : new URLSearchParams({ backup_source: source || '', ...fields, action });
        const response = await fetch(base + path, { method: 'POST', headers, body });
        cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
        const result = response.headers.get('content-disposition')?.startsWith('attachment;')
            ? Buffer.from(await response.arrayBuffer()) : await response.json();
        assert.equal(response.status, expected, action + ' ' + JSON.stringify(result).slice(0, 400));
        csrf = result.csrf_token || csrf;
        source = result.data?.local_backup?.source || source;
        return result;
    };
}

async function main() {
    const operator = client('operator');
    const manager = client('manager');
    assert.ok((await operator('lookups')).data.local_backup.source);
    assert.equal((await manager('lookups')).data.local_backup, undefined);
    await manager('backup_manifest', {}, 403);
    await client('anonymous')('backup_manifest', {}, 401);
    await client('outsider')('backup_manifest', {}, 403);
    await client('operator')('backup_manifest', {}, 403);
    await operator('backup_manifest', {}, 403, '/__fixture/disabled');
    await operator('backup_manifest', { backup_source: '0'.repeat(64) }, 403);
    await operator('backup_record', { id: 2 }, 404);

    const title = '=1+1 فراخوان آزمایشی';
    const create = () => operator('create', {
        notice_type: 'tender', title, request_id: requestId(), registered_on_fa: '1405/06/31',
        participation_status: 'registered', currency: 'تومان',
    }, 201);
    const { id } = await create();
    for (let i = 0; i < 25; i++) await create();
    const manifest = async () => {
        const items = [];
        let after = 0, upper;
        for (;;) {
            const { data } = await operator('backup_manifest', { after_id: after, ...(upper === undefined ? {} : { upper_id: upper }) });
            assert.ok(data.items.length <= 25);
            items.push(...data.items);
            if (data.done) return items;
            upper = data.upper_id;
            after = data.items.at(-1).id;
        }
    };
    const inventory = await manifest();
    assert.ok(inventory.length > 25);
    assert.equal(new Set(inventory.map(item => item.id)).size, inventory.length);
    assert.ok(!inventory.some(item => item.id === '2'));
    const record = async () => (await operator('backup_record', { id })).data;
    const initial = await record();
    assert.equal(inventory.find(item => item.id === String(id)).revision, initial.revision);
    assert.equal(initial.notice.title, title);
    assert.equal(initial.notice.owner_usr_uid, undefined);
    assert.equal(initial.notice.secondary_guarantee, null);
    await operator(undefined, { mode: 'legacy_backup_file', id }, 200, '/__fixture/state');
    const withLegacy = await record();
    assert.notEqual(initial.revision, withLegacy.revision);
    assert.equal(withLegacy.files[0].legacy_reference, 'fixture-legacy-file');
    assert.equal(Number(withLegacy.files[0].is_downloadable), 0);

    await operator('set_favorite', { id, is_favorite: '1' });
    const favorite = await record();
    assert.notEqual(withLegacy.revision, favorite.revision);
    const body = new FormData();
    body.append('action', 'create_event');
    body.append('id', id);
    body.append('request_id', requestId());
    body.append('body', 'شرح آزمایشی پیوست');
    const pdf = Buffer.from('%PDF-1.4\nbackup test\n%%EOF\n');
    body.append('attachments[]', new Blob([pdf], { type: 'application/pdf' }), 'پیوست آزمایشی.pdf');
    const { event_id: eventId } = await manager('create_event', body);
    const withFile = await record();
    const file = withFile.files.find(item => item.event_id == eventId);
    assert.ok(file);
    const sha = createHash('sha256').update(pdf).digest('hex');
    assert.equal(file.sha256, sha);
    assert.notEqual(withFile.revision, favorite.revision);
    assert.equal(withFile.events[0].after_data.publication_hash, undefined);
    assert.equal(file.storage_path, undefined);
    assert.equal(withFile.notifications[0].event_id, Number(eventId));
    assert.equal(withFile.notifications[0].read_at, null);
    assert.equal(withFile.readers.length, 0);
    assert.deepEqual(await operator('backup_file', { id, file_id: file.id, sha256: sha }), pdf);
    await operator('backup_file', { id: 2, file_id: file.id, sha256: sha }, 404);
    await operator('backup_file', { id, file_id: file.id, sha256: '0'.repeat(64) }, 409);
    await manager('backup_file', { id, file_id: file.id, sha256: sha }, 403);
    assert.equal((await record()).revision, withFile.revision);
    await operator('mark_events_seen', { id, event_ids: JSON.stringify([Number(eventId)]) });
    const seen = await record();
    assert.notEqual(seen.revision, withFile.revision);
    assert.ok(seen.notifications[0].read_at);
    assert.ok(seen.readers[0].last_seen_at);
    assert.equal((await manifest()).find(item => item.id === String(id)).revision, seen.revision);
    console.log('Procurement backup API checks passed.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
