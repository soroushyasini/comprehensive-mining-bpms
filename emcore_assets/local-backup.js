import { sha256 } from './local-backup-sha256.js?v=2.4.0';

const stateName = '.emcore-backup.json';
const indexName = 'نمایه.html';
const reportName = 'گزارش آخرین اجرا.html';
const versionsName = 'نسخه‌ها';
const workbookName = 'مشخصات.xlsx';
const dataName = 'اطلاعات.json';
const missing = 'فایل در مخزن موجود نیست';
const fa = new Intl.NumberFormat('fa-IR');
const encoder = new TextEncoder();

export class BackupError extends Error {
    constructor(message, { pause = false, status } = {}) {
        super(message);
        this.pause = pause;
        this.status = status;
    }
}

function safeName(value, limit) {
    return String(value ?? '').normalize('NFC')
        .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
        .replace(/\s+/g, ' ').trim().slice(0, limit).toWellFormed().replace(/[.\s]+$/g, '');
}

function href(path) {
    return path.map(part => encodeURIComponent(part)).join('/');
}

function html(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
}

function link(path, label) {
    return '<a href="' + href(path) + '">' + html(label) + '</a>';
}

function page(title, body, search = false) {
    const script = search ? `<script>
        document.querySelector('#search').addEventListener('input', function () {
            const normalize = value => value.toLowerCase().replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
                .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/ي/g,'ی').replace(/ك/g,'ک');
            const query = normalize(this.value.trim());
            for (const row of document.querySelectorAll('[data-record]')) row.hidden = !normalize(row.textContent).includes(query);
        });
    </script>` : '';
    return `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src '${search ? "unsafe-inline" : "none"}'">
        <title>${html(title)}</title><style>
        body{font:16px/1.8 Tahoma,"Segoe UI",sans-serif;max-inline-size:65rem;margin:2rem auto;padding-inline:1rem;color:CanvasText;background:Canvas}
        li{margin-block:.35rem;overflow-wrap:anywhere} input{font:inherit;padding:.4rem;margin-inline-start:.5rem}
        a:focus-visible,input:focus-visible{outline:2px solid Highlight;outline-offset:2px} small{display:block}
        </style><h1>${html(title)}</h1>${body}${script}</html>`;
}

async function write(dir, name, body, signal) {
    const file = await dir.getFileHandle(name, { create: true });
    const writer = await file.createWritable();
    try {
        await writer.write(body);
        signal?.throwIfAborted();
        await writer.close();
    } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
    }
}

async function readState(dir) {
    try {
        const handle = await dir.getFileHandle(stateName);
        const text = await (await handle.getFile()).text();
        // An interrupted first create can leave an empty placeholder.
        return text ? JSON.parse(text) : null;
    } catch (error) {
        if (error.name === 'NotFoundError') return null;
        if (error instanceof SyntaxError) throw new BackupError('فایل وضعیت پوشه خوانده نشد. پوشهٔ دیگری انتخاب کنید.', { pause: true });
        throw error;
    }
}

async function folder(root, path, create = false) {
    for (const name of path) root = await root.getDirectoryHandle(name, { create });
    return root;
}

async function localFile(root, path) {
    try {
        const dir = await folder(root, path.slice(0, -1));
        return await (await dir.getFileHandle(path.at(-1))).getFile();
    } catch (error) {
        if (error.name === 'NotFoundError') return null;
        throw error;
    }
}

function digestHex(hash) {
    return Array.from(hash.digest(), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function checksum(stream, signal, onChunk = () => {}) {
    const hash = sha256.create();
    let size = 0;
    for await (const chunk of stream) {
        signal.throwIfAborted();
        hash.update(chunk);
        size += chunk.byteLength;
        await onChunk(chunk, size);
    }
    signal.throwIfAborted();
    return { size, sha: digestHex(hash) };
}

function fileMatches(file, checked) {
    return checked.size === file.size && checked.sha === file.sha256;
}

async function keepAttachment(dir, file, prior, adapter, id, signal, notify) {
    if (prior && prior.size === file.size && fileMatches(file, await checksum(prior.stream(), signal))) return false;
    signal.throwIfAborted();
    notify({ file: file.name, received: 0, size: file.size });
    const target = await folder(dir, file.path.slice(0, -1), true);
    const handle = await target.getFileHandle(file.path.at(-1), { create: true });
    const writer = await handle.createWritable();
    try {
        const response = await adapter.download(id, file, signal);
        if (!response.body) throw new BackupError('دریافت پیوست بدون محتوا پایان یافت.');
        const checked = await checksum(response.body, signal, async (chunk, received) => {
            if (received > file.size) throw new BackupError('اندازهٔ پیوست با مقدار ثبت‌شده یکسان نیست.');
            await writer.write(chunk);
            notify({ file: file.name, received, size: file.size });
        });
        if (!fileMatches(file, checked)) throw new BackupError('اندازه یا محتوای پیوست با فایل ثبت‌شده یکسان نیست.');
        await writer.close();
        return true;
    } catch (error) {
        await writer.abort().catch(() => {});
        if (error instanceof TypeError) throw new BackupError('دریافت فایل قطع شد. پس از برقراری اتصال، پشتیبان‌گیری را ادامه دهید.', { pause: true });
        throw error;
    }
}

function attachmentPath(file) {
    const extension = String(file.extension || '').toLowerCase();
    const suffix = /^[a-z0-9]{1,12}$/.test(extension) ? '.' + extension : '';
    const name = suffix && file.name.toLowerCase().endsWith(suffix) ? file.name.slice(0, -suffix.length) : file.name;
    const stem = safeName(name, 42) || 'پیوست';
    return ['پیوست‌ها', checkedPart(file.group), file.id + '-' + file.sha256.slice(0, 16) + '-' + stem + suffix];
}

function versionName(capturedAt, revision) {
    const stamp = String(capturedAt).slice(0, 19).replace(' ', '_').replace(/[T:]/g, '');
    if (!/^\d{4}-\d{2}-\d{2}_?\d{6}$/.test(stamp)) throw new BackupError('زمان ثبت نسخه از سرور معتبر نیست.');
    return stamp + '-' + revision.slice(0, 16);
}

function recordPage(entry, versions) {
    const items = versions.map(version => {
        const base = [versionsName, version.name];
        const files = version.files.map(file => '<li>' + (file.path ? link(file.path, file.name) : html(file.name) + ' (' + missing + ')') + '</li>');
        return '<li><strong>' + html(version.label) + '</strong> · ' + link([...base, workbookName], 'اکسل')
            + ' · ' + link([...base, dataName], 'اطلاعات JSON')
            + (files.length ? '<details><summary>پیوست‌های این نسخه</summary><ul>' + files.join('') + '</ul></details>' : '') + '</li>';
    });
    return page(entry.title, '<p>' + link(['..', indexName], 'بازگشت به نمایهٔ اصلی') + '</p><ol>' + items.join('') + '</ol>');
}

function catalog(state) {
    const rows = Object.entries(state.records).filter(([, entry]) => entry.current)
        .sort(([a], [b]) => Number(b) - Number(a));
    const items = archived => rows.filter(([, entry]) => !!entry.archived === archived).map(([id, entry]) =>
        '<li data-record><bdi>' + html(fa.format(Number(id))) + '</bdi> · ' + link([entry.folder, indexName], entry.title) + '</li>').join('');
    return page(state.title, '<p>' + link([reportName], 'گزارش آخرین اجرا') + '</p>'
        + '<label>جست‌وجو با عنوان یا شناسه<input id="search" type="search"></label>'
        + '<h2>فراخوان‌ها</h2><ul>' + items(false) + '</ul><h2>آرشیو محلی</h2><ul>' + items(true) + '</ul>', true);
}

const countLabels = {
    checked: 'بررسی‌شده', added: 'جدید', updated: 'به‌روزشده', unchanged: 'بدون تغییر',
    archived: 'آرشیوشده', failed: 'ناقص', missing: 'پیوست قدیمی بدون فایل', downloaded: 'پیوست ذخیره‌شده',
};

function counts(run) {
    return { ...run.counts, failed: Object.keys(run.failures).length };
}

function runReport(state, adapter, status) {
    const run = state.run;
    const stats = Object.entries(counts(run)).map(([key, value]) => '<li>' + countLabels[key] + ' · ' + fa.format(value) + '</li>');
    const issues = Object.entries(run.failures).map(([id, error]) => '<li>فراخوان ' + fa.format(Number(id)) + ' · ' + html(error) + '</li>');
    for (const [id, entry] of Object.entries(state.records)) {
        if (entry.seen !== run.id || !entry.current) continue;
        for (const name of entry.missing || []) issues.push('<li>فراخوان ' + fa.format(Number(id)) + ' · ' + html(name) + ' · ' + missing + '</li>');
    }
    const lastSuccess = state.lastSuccess ? adapter.displayTime(state.lastSuccess) : 'هنوز ثبت نشده است';
    return page('گزارش آخرین اجرا', '<p>' + link([indexName], 'نمایهٔ اصلی') + '</p><p>' + html(status) + '</p>'
        + '<p>آخرین پشتیبان کامل · ' + html(lastSuccess) + '</p><ul>' + stats.join('')
        + '</ul>' + (issues.length ? '<h2>موارد نیازمند رسیدگی</h2><ul>' + issues.join('') + '</ul>' : ''));
}

function newRun() {
    return {
        id: crypto.randomUUID(), after: '0', upper: null, total: 0, scanned: false,
        counts: { checked: 0, added: 0, updated: 0, unchanged: 0, archived: 0, missing: 0, downloaded: 0 },
        failures: {},
    };
}

async function readDestination(destination, adapter, create) {
    let dir;
    try {
        dir = await folder(destination, ['EMCORE', adapter.title], create);
    } catch (error) {
        if (!create && error.name === 'NotFoundError') return {};
        throw error;
    }
    let state = await readState(dir);
    if (!state && create) {
        for await (const name of dir.keys()) {
            if (name !== stateName) throw new BackupError('پوشهٔ ماژول از قبل فایل دارد. پوشهٔ مقصد دیگری انتخاب کنید.', { pause: true });
        }
        state = { format: 1, source: adapter.source, module: adapter.key, title: adapter.title, records: {} };
        await write(dir, stateName, JSON.stringify(state));
    }
    if (state && (state.format !== 1 || state.source !== adapter.source || state.module !== adapter.key
        || !state.records || typeof state.records !== 'object')) {
        throw new BackupError('این پوشه به حساب یا نسخهٔ دیگری از سامانه تعلق دارد. پوشهٔ دیگری انتخاب کنید.', { pause: true });
    }
    return { dir, state };
}

function checkedId(id) {
    if (!/^[1-9]\d*$/.test(String(id))) throw new BackupError('شناسهٔ فراخوان معتبر نیست.');
    return String(id);
}

function checkedPart(value) {
    if (typeof value !== 'string' || !value || value === '.' || value === '..' || /[/\\]/.test(value)) {
        throw new BackupError('نام پوشه در فایل وضعیت معتبر نیست.', { pause: true });
    }
    return value;
}

async function isIntact(root, files) {
    if (!root) return false;
    for (const item of files) {
        const file = await localFile(root, item.path.map(checkedPart));
        if (!file || file.size !== item.size || (item.modified !== undefined && file.lastModified !== item.modified)) return false;
    }
    return true;
}

function pauseError(error) {
    return error.pause || ['AbortError', 'QuotaExceededError', 'NotAllowedError', 'SecurityError',
        'NotReadableError', 'NoModificationAllowedError', 'InvalidStateError'].includes(error.name);
}

function errorMessage(error) {
    if (error.name === 'QuotaExceededError') return 'فضای کافی برای نوشتن فایل وجود ندارد.';
    if (error.name === 'AbortError') return 'پشتیبان‌گیری متوقف شد.';
    if (['NotAllowedError', 'SecurityError', 'NoModificationAllowedError'].includes(error.name)) return 'دسترسی نوشتن در پوشه برقرار نیست.';
    if (error instanceof BackupError) return error.message;
    return 'خواندن یا نوشتن فایل پشتیبان با خطا روبه‌رو شد.';
}

export async function runLocalBackup(destination, adapter, signal, onProgress) {
    const { dir, state } = await readDestination(destination, adapter, true);
    if (!state.run || state.run.finished) state.run = newRun();
    const run = state.run;
    const save = () => write(dir, stateName, JSON.stringify(state));
    const notify = (extra = {}) => onProgress({ ...counts(run), total: run.total, lastSuccess: state.lastSuccess, ...extra });
    const seen = entry => {
        entry.seen = run.id;
        entry.archived = false;
    };
    const publish = async (id, data, entry) => {
        const record = adapter.describe(data);
        if (checkedId(record.id) !== id || !/^[a-f0-9]{64}$/.test(record.revision)) throw new BackupError('نسخهٔ فراخوان معتبر نیست.');
        const currentTitle = record.title || 'فراخوان بدون عنوان';
        entry.folder ||= id + ' - ' + (safeName(currentTitle, 58) || 'فراخوان');
        const recordDir = await folder(dir, [checkedPart(entry.folder)], true);
        const pending = entry.pending?.revision === record.revision ? entry.pending : {
            revision: record.revision,
            name: versionName(record.capturedAt, record.revision) + '-' + run.id.slice(0, 8), completed: {},
        };
        entry.pending = pending;
        state.records[id] = entry;
        await save();

        const files = [];
        for (const file of record.files) {
            signal.throwIfAborted();
            if (!file.downloadable) {
                files.push({ ...file, status: missing });
                continue;
            }
            if (!/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.size) || file.size < 0) {
                throw new BackupError('اندازه یا شناسهٔ بررسی پیوست در سامانه ثبت نشده است.');
            }
            checkedId(file.id);
            const path = attachmentPath(file);
            const previous = await localFile(recordDir, path);
            const verified = pending.completed[file.id];
            const matches = previous && verified?.sha256 === file.sha256 && verified.size === previous.size
                && verified.modified === previous.lastModified && verified.size === file.size;
            if (!matches) {
                const downloaded = await keepAttachment(recordDir, { ...file, path }, previous, adapter, id, signal, notify);
                const saved = await localFile(recordDir, path);
                if (!saved || saved.size !== file.size) throw new BackupError('فایل کامل در پوشه ثبت نشد.');
                pending.completed[file.id] = { sha256: file.sha256, size: saved.size, modified: saved.lastModified };
                if (downloaded) run.counts.downloaded++;
                await save();
            }
            files.push({ ...file, path, status: 'ذخیره‌شده' });
        }

        const version = {
            name: pending.name, revision: record.revision, label: adapter.displayTime(record.capturedAt),
            files: files.map(({ path, name }) => ({ path, name })),
        };
        const versions = [version, ...(entry.versions || [])];
        const versionDir = await folder(recordDir, [versionsName, checkedPart(version.name)], true);
        const workbook = await adapter.workbook(data, files);
        const json = encoder.encode(JSON.stringify({ format: 1, ...data, local_files: files }, null, 2));
        await write(versionDir, workbookName, workbook, signal);
        await write(versionDir, dataName, json, signal);
        const artifacts = [
            { path: [versionsName, version.name, workbookName], size: workbook.byteLength },
            { path: [versionsName, version.name, dataName], size: json.byteLength },
            ...files.filter(file => file.path).map(file => ({
                path: file.path, size: file.size, modified: pending.completed[file.id].modified,
            })),
        ];
        if (!await isIntact(recordDir, artifacts)) throw new BackupError('برخی فایل‌های نسخه روی دیسک پیدا نشدند.');
        const wasSaved = Boolean(entry.current);
        Object.assign(entry, { current: record.revision, title: currentTitle, versions, artifacts,
            missing: files.filter(file => !file.path).map(file => file.name) });
        entry.indexDirty = true;
        delete entry.pending;
        run.counts[wasSaved ? 'updated' : 'added']++;
    };
    const publishIndex = async entry => {
        const recordDir = await folder(dir, [checkedPart(entry.folder)], true);
        const existing = await localFile(recordDir, [indexName]);
        if (!entry.indexDirty && existing?.size === entry.indexSize) return;
        const index = encoder.encode(recordPage(entry, entry.versions));
        await write(recordDir, indexName, index);
        entry.indexSize = index.byteLength;
        delete entry.indexDirty;
    };
    const saveReport = async status => {
        await write(dir, indexName, catalog(state));
        await write(dir, reportName, runReport(state, adapter, status));
    };
    const capture = async (id, entry) => {
        let record;
        try {
            record = await adapter.record(id, signal);
        } catch (error) {
            if (error.status === 404) return false;
            throw error;
        }
        await publish(id, record, entry);
        return true;
    };

    try {
        await save();
        notify({ message: 'در حال بررسی فراخوان‌ها…' });
        if (run.scanned) {
            for (const id of Object.keys(run.failures)) {
                signal.throwIfAborted();
                const entry = state.records[id] || {};
                try {
                    if (await capture(id, entry)) {
                        seen(entry);
                        run.counts.missing += (entry.missing || []).length;
                    } else delete entry.seen;
                    delete run.failures[id];
                } catch (error) {
                    if (signal.aborted || pauseError(error) || !(error instanceof BackupError)) throw error;
                    run.failures[id] = error.message;
                }
                await save();
                if (entry.current && !run.failures[id] && !entry.archived) await publishIndex(entry);
                notify();
            }
        }
        while (!run.scanned) {
            signal.throwIfAborted();
            const manifest = await adapter.manifest(run.after, run.upper, signal);
            run.upper = manifest.upper_id;
            run.total = manifest.total;
            if (!manifest.done && !manifest.items.length) throw new BackupError('فهرست پشتیبان از سرور کامل دریافت نشد.', { pause: true });
            for (const item of manifest.items) {
                signal.throwIfAborted();
                const id = checkedId(item.id);
                const entry = state.records[id] || {};
                let found = true;
                let unchanged = false;
                try {
                    if (entry.current === item.revision && await isIntact(
                        await folder(dir, [checkedPart(entry.folder)]).catch(error => {
                            if (error.name !== 'NotFoundError') throw error;
                            return null;
                        }), entry.artifacts)) {
                        run.counts.unchanged++;
                        delete entry.pending;
                        unchanged = true;
                    } else {
                        found = await capture(id, entry);
                    }
                    if (found) run.counts.missing += (entry.missing || []).length;
                } catch (error) {
                    if (signal.aborted || pauseError(error) || !(error instanceof BackupError)) throw error;
                    run.failures[id] = error.message;
                }
                if (state.records[id] && found) seen(entry);
                run.after = id;
                run.counts.checked++;
                if (!unchanged) await save();
                if (entry.current && found && !run.failures[id]) await publishIndex(entry);
                notify();
            }
            run.scanned = manifest.done;
            await save();
        }

        for (const [id, entry] of Object.entries(state.records)) {
            if (entry.current && entry.indexDirty) await publishIndex(entry);
            if (!entry.current || entry.seen === run.id) continue;
            if (run.failures[id]) continue;
            if (!entry.archived) run.counts.archived++;
            entry.archived = true;
        }
        const complete = Object.keys(run.failures).length === 0;
        const status = complete ? 'پشتیبان‌گیری کامل شد.' : 'پشتیبان‌گیری با موارد ناقص پایان یافت.';
        const lastSuccess = state.lastSuccess;
        if (complete) state.lastSuccess = new Date().toISOString();
        try {
            await saveReport(status);
            run.finished = complete;
            await save();
        } catch (error) {
            state.lastSuccess = lastSuccess;
            run.finished = false;
            throw error;
        }
        notify({ message: status, complete, canResume: !complete, failures: run.failures });
        return { complete, counts: counts(run) };
    } catch (error) {
        const message = errorMessage(error);
        await saveReport(message).catch(() => {});
        notify({ message, canResume: true, failures: run.failures });
        if (!(error instanceof BackupError) && error.name !== 'AbortError') console.error('EMCORE local backup', error);
        return { complete: false, counts: counts(run) };
    }
}

function handleStore() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('emcore-local-backup', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('destinations');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function storedHandle(key, handle) {
    const db = await handleStore();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction('destinations', handle ? 'readwrite' : 'readonly');
            const store = tx.objectStore('destinations');
            const request = handle ? store.put(handle, key) : store.get(key);
            tx.oncomplete = () => resolve(request.result);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

export function mountLocalBackup(dialog, trigger, adapter) {
    const ui = name => dialog.querySelector('[data-backup="' + name + '"]');
    const start = ui('start');
    const choose = ui('choose');
    const stop = ui('stop');
    const status = ui('status');
    const close = ui('close');
    const key = adapter.key + ':' + adapter.source;
    const lock = 'emcore-local-backup:' + adapter.key;
    let destination, controller, opening = 0, working = false;
    const supported = window.isSecureContext && typeof window.showDirectoryPicker === 'function' && Boolean(navigator.locks);

    function update(data) {
        start.textContent = data.canResume ? 'ادامهٔ پشتیبان‌گیری' : 'شروع پشتیبان‌گیری';
        if (data.message) status.textContent = data.message;
        if (data.lastSuccess) ui('last').textContent = adapter.displayTime(data.lastSuccess);
        if (data.checked !== undefined) {
            ui('progress').max = Math.max(1, data.total || 0, data.checked || 0);
            ui('progress').value = data.complete ? ui('progress').max : data.checked;
            ui('counts').textContent = 'بررسی‌شده ' + fa.format(data.checked) + ' از ' + fa.format(Math.max(data.total, data.checked))
                + ' · ذخیره‌شده ' + fa.format(data.added + data.updated) + ' · بدون تغییر ' + fa.format(data.unchanged)
                + ' · آرشیوشده ' + fa.format(data.archived) + ' · ناقص ' + fa.format(data.failed)
                + ' · پیوست قدیمی بدون فایل ' + fa.format(data.missing);
        }
        ui('transfer').hidden = !data.file;
        if (data.file) {
            ui('filename').textContent = data.file + ' · ' + fa.format(data.size ? Math.floor(100 * data.received / data.size) : 100) + '٪';
            ui('bytes').max = Math.max(1, data.size);
            ui('bytes').value = data.received;
        }
        if (data.failures) {
            ui('issues').replaceChildren(...Object.entries(data.failures).slice(0, 10).map(([id, message]) => {
                const item = document.createElement('li');
                item.textContent = 'فراخوان ' + fa.format(Number(id)) + ' · ' + message;
                return item;
            }));
        }
    }

    async function describeDestination() {
        ui('folder').textContent = destination?.name || 'هنوز انتخاب نشده است';
        ui('last').textContent = 'هنوز ثبت نشده است';
        if (!destination || await destination.queryPermission({ mode: 'readwrite' }) !== 'granted') return;
        const { state } = await readDestination(destination, adapter, false);
        update({ lastSuccess: state?.lastSuccess, canResume: state?.run && !state.run.finished });
    }

    function setWorking(value) {
        working = value;
        start.disabled = value || !supported;
        choose.disabled = value || !supported;
        stop.hidden = !controller;
        close.disabled = value;
    }

    async function pick() {
        const handle = await window.showDirectoryPicker({ id: 'emcore-backup-' + adapter.key, mode: 'readwrite' });
        await readDestination(handle, adapter, false);
        destination = handle;
        await storedHandle(key, handle).catch(() => {});
        await describeDestination();
    }

    trigger.onclick = async () => {
        const generation = ++opening;
        if (!dialog.open) dialog.showModal();
        setWorking(false);
        status.textContent = supported ? '' : 'برای پشتیبان‌گیری، پنل را از نشانی امن سامانه در Edge یا Chrome باز کنید.';
        if (!supported) return;
        start.disabled = true;
        choose.disabled = true;
        try {
            const handle = await storedHandle(key).catch(() => null);
            if (generation === opening && !working) {
                destination = handle || destination;
                await describeDestination();
            }
        } catch (error) {
            status.textContent = errorMessage(error);
        } finally {
            if (!working && generation === opening) { start.disabled = false; choose.disabled = false; }
        }
    };
    close.onclick = () => dialog.close();
    dialog.addEventListener('cancel', event => { if (working) event.preventDefault(); });
    dialog.addEventListener('close', () => { opening++; trigger.focus(); });
    choose.onclick = async () => {
        opening++;
        setWorking(true);
        try {
            await pick();
            status.textContent = 'پوشهٔ مقصد انتخاب شد.';
        } catch (error) {
            if (error.name !== 'AbortError') status.textContent = errorMessage(error);
        } finally {
            setWorking(false);
        }
    };
    start.onclick = async () => {
        setWorking(true);
        ui('issues').replaceChildren();
        try {
            if (!destination) await pick();
            else if (await destination.requestPermission({ mode: 'readwrite' }) !== 'granted') {
                throw new BackupError('برای ذخیرهٔ فایل‌ها، دسترسی پوشه را تأیید یا پوشهٔ دیگری انتخاب کنید.');
            }
            controller = new AbortController();
            stop.hidden = false;
            await navigator.locks.request(lock, { ifAvailable: true }, async acquired => {
                if (!acquired) throw new BackupError('پشتیبان‌گیری در تب دیگری در حال اجراست.');
                await runLocalBackup(destination, adapter, controller.signal, update);
            });
        } catch (error) {
            if (error.name !== 'AbortError') status.textContent = errorMessage(error);
        } finally {
            controller = null;
            setWorking(false);
        }
    };
    stop.onclick = () => { controller?.abort(); };
}
