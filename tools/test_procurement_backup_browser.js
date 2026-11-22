'use strict';

// Use the isolated fixture with the backup flag and its real SheetJS asset.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const load = name => require(path.join(process.env.EMCORE_TEST_NODE_MODULES, name));
const { chromium } = load('playwright-core');
const XLSX = load('xlsx');
const base = 'http://127.0.0.1:33380';
const endpoint = base + '/emcore_api/emcore_procurement_notices.php';
const title = 'آزمون پشتیبان «پروژه» / ' + 'مناقصهٔ نمونه '.repeat(12);

async function post(context, action, fields, actor) {
    const headers = { 'X-Emcore-Fixture-Actor': actor };
    const lookup = await context.request.post(endpoint, { headers, form: { action: 'lookups' } });
    headers['X-CSRF-Token'] = (await lookup.json()).csrf_token;
    const input = action === 'create_event' ? { multipart: fields } : { form: fields };
    const response = await context.request.post(endpoint, { headers, ...input });
    const result = await response.json();
    assert.ok(result.success, action + ': ' + JSON.stringify(result));
    return result;
}

async function main() {
    const browser = await chromium.launch({ executablePath: process.env.EMCORE_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
    try {
        const context = await browser.newContext();
        const sheetJs = readFileSync(path.join(process.env.EMCORE_TEST_NODE_MODULES, 'xlsx/dist/xlsx.full.min.js'));
        await context.route('**/lib/xlsx.full.min_2.js', route => route.fulfill({
            contentType: 'application/javascript', body: sheetJs,
        }));
        await context.addInitScript(() => {
            // Exercise the browser's actual directory and writable handles. Select an
            // isolated private directory so the native picker never touches user files.
            window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('test-backup', { create: true });
            const writable = FileSystemFileHandle.prototype.createWritable;
            FileSystemFileHandle.prototype.createWritable = function (...args) {
                if (window.backupSimulateFullDisk && this.name === 'مشخصات.xlsx') {
                    throw new DOMException('Fixture disk full', 'QuotaExceededError');
                }
                return writable.apply(this, args);
            };
            const fetchBackup = window.fetch;
            window.fetch = async function (url, options) {
                const id = options?.body?.get?.('file_id');
                if (!id || !window.backupFixtureFiles?.[id]) {
                    return fetchBackup.apply(this, arguments);
                }
                await window.noteBackupFileRequest(id);
                const content = window.backupFixtureFiles[id];
                if (window.backupInterruptFile !== id) return new Response(content, {
                    headers: { 'Content-Disposition': 'attachment; filename="fixture.pdf"' },
                });
                window.backupInterruptFile = null;
                window.backupInterruptedRequest = id;
                let sent = false;
                return new Response(new ReadableStream({
                    pull(controller) {
                        if (sent) controller.error(new TypeError('Fixture disconnected mid-transfer'));
                        else { controller.enqueue(new Uint8Array(4096)); sent = true; }
                    },
                }), { headers: { 'Content-Disposition': 'attachment; filename="fixture.pdf"' } });
            };
        });
        const request = () => randomBytes(16).toString('hex');
        const { id } = await post(context, 'create', {
            action: 'create', notice_type: 'tender', registered_on_fa: '1405/06/31', title,
            currency: 'تومان', participation_status: 'registered', request_id: request(),
        }, 'operator');
        const other = await post(context, 'create', {
            action: 'create', notice_type: 'tender', registered_on_fa: '1405/06/31', title,
            currency: 'تومان', participation_status: 'registered', request_id: request(),
        }, 'operator');
        // These test files use a PDF header, with one payload large enough to stream.
        const pdf = Buffer.from('%PDF-1.4\nfirst attachment\n%%EOF\n');
        const large = Buffer.alloc(12 * 1024 * 1024, 0x20);
        Buffer.from('%PDF-1.4\nlarge attachment\n').copy(large);
        Buffer.from('%%EOF\n').copy(large, large.length - 6);
        for (const [name, contents] of [['اول.pdf', pdf], ['دوم.pdf', large]]) {
            await post(context, 'create_event', {
                action: 'create_event', id: String(id), body: '=1+1 شرح پیوست آزمایشی',
                request_id: request(), 'attachments[]': { name, mimeType: 'application/pdf', buffer: contents },
            }, 'manager');
        }
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const networkFailures = [];
        page.on('requestfailed', request => networkFailures.push((request.postData() || request.url()).slice(0, 180) + ' ' + request.failure()?.errorText));
        const receivedForNotice = [];
        const simulatedRequests = [];
        await page.exposeFunction('noteBackupFileRequest', id => simulatedRequests.push(id));
        page.on('request', request => {
            if (request.url() !== endpoint) return;
            const data = new URLSearchParams(request.postData());
            if (data.get('action') !== 'backup_file') return;
            if (data.get('id') === String(id)) {
                receivedForNotice.push(data.get('file_id'));
            }
        });
        const trigger = page.locator('#localBackupButton');
        const start = page.locator('[data-backup=start]');
        const status = page.locator('[data-backup=status]');
        const open = async () => {
            await page.goto(base + '/panel');
            await page.waitForFunction(() => typeof window.XLSX?.write === 'function' && typeof window.XLSX?.read === 'function');
            await trigger.click();
        };
        const state = () => page.evaluate(async () => {
            let dir = await navigator.storage.getDirectory();
            for (const name of ['test-backup', 'EMCORE', 'مناقصات و مزایدات']) dir = await dir.getDirectoryHandle(name);
            const file = await (await dir.getFileHandle('.emcore-backup.json')).getFile();
            return JSON.parse(await file.text());
        });
        const waitForStatus = async fragment => {
            try {
                await page.waitForFunction(text => document.querySelector('[data-backup=status]').textContent.includes(text), fragment, { timeout: 15000 });
            } catch (error) {
                throw new Error('Expected ' + fragment + ', got ' + await status.innerText() + '\n' + JSON.stringify({ receivedForNotice, networkFailures, errors }), { cause: error });
            }
        };
        await open();
        const lookup = await context.request.post(endpoint, { form: { action: 'lookups' } });
        const { csrf_token: token, data: lookupData } = await lookup.json();
        const detailResponse = await context.request.post(endpoint, {
            headers: { 'X-CSRF-Token': token },
            form: { action: 'backup_record', id, backup_source: lookupData.local_backup.source },
        });
        const { data: detail } = await detailResponse.json();
        const largeId = String(detail.files.at(-1).id);
        // Avoid the fixture server's intermittent truncation of large streams over
        // WSL loopback. HTTP byte equality is checked separately by the API suite.
        const prepareStreams = interrupt => page.evaluate(({ id, interrupt, bytes }) => {
            const content = Uint8Array.from(atob(bytes), char => char.charCodeAt(0));
            window.backupFixtureFiles = { [id]: content };
            window.backupInterruptFile = interrupt ? id : null;
        }, { id: largeId, interrupt, bytes: large.toString('base64') });
        await prepareStreams(true);
        await start.click();
        await waitForStatus('دریافت فایل قطع شد');
        assert.equal(receivedForNotice.length, 1, JSON.stringify({ networkFailures }));
        const interruptedFile = await page.evaluate(() => window.backupInterruptedRequest);
        assert.equal(interruptedFile, largeId);
        const requestsBeforeResume = receivedForNotice.length;
        const interrupted = await state();
        assert.equal(interrupted.records[id].current, undefined);
        assert.equal(Object.keys(interrupted.records[id].pending.completed).length, 1);
        const cursor = interrupted.run.after;
        await open();
        await prepareStreams(false);
        await page.waitForFunction(() => document.querySelector('[data-backup=start]').textContent.includes('ادامه'));
        assert.match(await start.innerText(), /ادامه/);
        await start.click();
        await waitForStatus('پشتیبان‌گیری کامل شد.');
        assert.equal(receivedForNotice.length, requestsBeforeResume);
        assert.deepEqual(simulatedRequests, [largeId, largeId]);
        const committed = await state();
        assert.equal(committed.records[id].versions.length, 1);
        assert.ok(committed.records[other.id].folder.startsWith(other.id + ' - '));
        assert.notEqual(committed.records[id].folder, committed.records[other.id].folder);
        assert.equal(committed.records[id].folder, interrupted.records[id].folder);
        assert.equal(committed.records[cursor].versions.length, 1);
        const result = await page.evaluate(async ({ id, entry }) => {
            let dir = await navigator.storage.getDirectory();
            for (const name of ['test-backup', 'EMCORE', 'مناقصات و مزایدات', entry.folder]) dir = await dir.getDirectoryHandle(name);
            const index = await (await (await dir.getFileHandle('نمایه.html')).getFile()).text();
            const revisions = await dir.getDirectoryHandle('نسخه‌ها');
            const version = await revisions.getDirectoryHandle(entry.versions[0].name);
            const details = JSON.parse(await (await (await version.getFileHandle('اطلاعات.json')).getFile()).text());
            const xlsx = Array.from(new Uint8Array(await (await (await version.getFileHandle('مشخصات.xlsx')).getFile()).arrayBuffer()));
            return { index, details, xlsx };
        }, { id, entry: committed.records[id] });
        const workbook = XLSX.read(Uint8Array.from(result.xlsx));
        assert.deepEqual(workbook.SheetNames, ['مشخصات', 'سوابق', 'پیوست‌ها', 'مشاهده‌ها', 'اعلان‌های مرتبط']);
        const eventSheet = workbook.Sheets['سوابق'];
        assert.ok(Object.values(eventSheet).some(cell => cell?.v === '=1+1 شرح پیوست آزمایشی' && cell.t === 's' && !cell.f));
        assert.equal(result.details.local_files.length, 2);
        assert.match(result.index, /اکسل/);
        assert.ok(result.details.local_files.every(file => file.status === 'ذخیره‌شده'));
        assert.ok(result.details.notifications.every(item => item.read_at === null));

        await start.click();
        await waitForStatus('پشتیبان‌گیری کامل شد.');
        assert.equal(receivedForNotice.length, requestsBeforeResume);
        assert.deepEqual(simulatedRequests, [largeId, largeId]);
        assert.equal((await state()).records[id].versions.length, 1);
        await post(context, 'set_favorite', { action: 'set_favorite', id, is_favorite: '1' }, 'operator');
        await post(context, 'delete', { action: 'delete', id: String(other.id), lock_version: '1' }, 'operator');
        await page.evaluate(() => { window.backupSimulateFullDisk = true; });
        await start.click();
        await waitForStatus('فضای کافی برای نوشتن فایل وجود ندارد.');
        assert.equal((await state()).records[id].current, committed.records[id].current);
        await page.evaluate(() => { window.backupSimulateFullDisk = false; });
        await start.click();
        await waitForStatus('پشتیبان‌گیری کامل شد.');
        const changed = await state();
        assert.equal(receivedForNotice.length, requestsBeforeResume);
        assert.deepEqual(simulatedRequests, [largeId, largeId]);
        assert.equal(changed.records[id].versions.length, 2);
        assert.ok(changed.records[other.id].archived);
        const offlineIndex = await page.evaluate(async () => {
            let dir = await navigator.storage.getDirectory();
            for (const name of ['test-backup', 'EMCORE', 'مناقصات و مزایدات']) dir = await dir.getDirectoryHandle(name);
            return (await (await dir.getFileHandle('نمایه.html')).getFile()).text();
        });
        const offline = await context.newPage();
        await offline.setContent(offlineIndex);
        const persianId = String(other.id).replace(/\d/g, digit => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
        await offline.getByRole('searchbox').fill(persianId);
        const archived = offline.locator('[data-record]').filter({ hasText: persianId + ' · ' });
        assert.ok(await archived.first().isVisible());
        assert.match(await offline.locator('[data-record]:visible').first().textContent(), /آزمون پشتیبان/);
        assert.equal(errors.length, 0, errors.join('\n'));
        await context.close();
        console.log('Procurement backup Chromium checks passed.');
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
