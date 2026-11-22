import { BackupError, mountLocalBackup } from './local-backup.js?v=1';

const groups = {
    notice_document: 'مدارک فراخوان',
    final_submission: 'ارسال نهایی',
    activity_attachment: 'سوابق',
};

function transport(url, csrfToken, source) {
    return async (action, data, signal) => {
        let response;
        try {
            response = await fetch(url, {
                method: 'POST', credentials: 'same-origin', cache: 'no-store', signal,
                headers: { 'X-CSRF-Token': csrfToken() },
                body: new URLSearchParams({ ...data, action, backup_source: source }),
            });
        } catch (error) {
            if (signal.aborted) throw error;
            throw new BackupError('ارتباط با سامانه قطع شد. پس از برقراری اتصال، پشتیبان‌گیری را ادامه دهید.', { pause: true });
        }
        const type = response.headers.get('Content-Type') || '';
        if (action === 'backup_file' && response.ok && response.headers.get('Content-Disposition')?.startsWith('attachment;')) {
            return response;
        }
        let payload;
        if (type.includes('application/json')) {
            try { payload = await response.json(); }
            catch (error) {
                if (signal.aborted) throw error;
                throw new BackupError('پاسخ سامانه کامل دریافت نشد. دوباره تلاش کنید.', { pause: true });
            }
        }
        if (response.redirected || response.status === 401 || response.status === 403 || (!payload && response.ok)) {
            throw new BackupError('نشست یا دسترسی سامانه را بررسی کنید. پس از ورود، پنل را دوباره باز کنید و پشتیبان‌گیری را ادامه دهید.', { pause: true });
        }
        if (!response.ok || !payload?.success || action === 'backup_file') {
            throw new BackupError(payload?.error || 'دریافت اطلاعات پشتیبان از سرور ناموفق بود.', {
                pause: action === 'backup_manifest' || response.status === 429 || response.status >= 500,
                status: response.status,
            });
        }
        return payload.data;
    };
}

export function mountProcurementBackup({ dialog, trigger, apiUrl, csrfToken, source, format }) {
    const api = transport(apiUrl, csrfToken, source);
    mountLocalBackup(dialog, trigger, {
        key: 'procurement_notices',
        title: 'مناقصات و مزایدات',
        source: location.origin + ':' + source,
        manifest(after, upper, signal) {
            return api('backup_manifest', upper === null ? { after_id: after } : { after_id: after, upper_id: upper }, signal);
        },
        record: (id, signal) => api('backup_record', { id }, signal),
        download: (id, file, signal) => api('backup_file', { id, file_id: file.id, sha256: file.sha256 }, signal),
        describe(data) {
            return {
                id: data.notice.id,
                title: data.notice.title,
                revision: data.revision,
                capturedAt: data.captured_at,
                files: data.files.map(file => ({
                    id: String(file.id), eventId: file.event_id, name: file.original_filename || file.legacy_reference || 'پیوست بدون نام',
                    group: groups[file.file_role], size: Number(file.file_size),
                    sha256: file.sha256, extension: file.extension,
                    downloadable: Number(file.is_downloadable) === 1,
                })),
            };
        },
        displayTime(value) {
            if (!String(value).endsWith('Z')) return format.time(value);
            const local = new Intl.DateTimeFormat('sv-SE', {
                timeZone: 'Asia/Tehran', calendar: 'gregory', year: 'numeric', month: '2-digit',
                day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
            }).format(new Date(value));
            return format.time(local);
        },
        workbook(data, files) {
            if (!format.workbookReady()) {
                throw new BackupError('کتابخانهٔ اکسل بارگیری نشده است. پنل را دوباره باز کنید و ادامه دهید.', { pause: true });
            }
            const { notice, events, readers, notifications } = data;
            const eventById = new Map(events.map(event => [String(event.id), event]));
            const eventFor = id => eventById.get(String(id));
            const [headers, values] = format.noticeRows([{ ...notice, file_count: files.length }]);
            const info = headers.map((label, index) => [label, values[index]]);
            info[info.length - 2][1] = format.time(notice.created_at);
            info[info.length - 1][1] = format.time(notice.updated_at);
            info.push(
                ['نشان‌شده', Number(notice.is_favorite) === 1 ? 'بله' : 'خیر'],
                ['نتیجهٔ پیشنهادی', format.result(notice.pending_result)],
                ['وضعیت گردش کار', format.stage(notice.workflow_stage)],
                ['پروندهٔ پیگیری قدیمی', notice.legacy_native_link ? 'بله' : 'خیر'],
                ['تاریخ محاسبهٔ فرصت', format.time(data.today)],
                ['زمان تهیهٔ نسخه', format.time(data.captured_at)]
            );
            const workbook = format.makeWorkbook([
                ['مشخصات', [['مشخصه', 'مقدار'], ...info]],
                ['سوابق', [['شناسهٔ رویداد', 'نوع', 'نویسنده', 'نقش', 'زمان', 'شرح', 'جزئیات', 'اصلاحیهٔ رویداد'],
                    ...events.map(event => [
                        event.id, format.eventType(event), event.author_name, format.role(event), format.time(event.created_at),
                        event.body, format.eventDetails(event).join('\n'), event.corrects_event_id,
                    ])]],
                ['پیوست‌ها', [['شناسهٔ فایل', 'نام اصلی', 'نوع', 'اندازه (بایت)', 'وضعیت', 'مسیر نسبت به اکسل',
                    'شناسهٔ رویداد', 'شرح رویداد', 'نویسندهٔ رویداد', 'زمان رویداد', 'بارگذاری‌کننده', 'زمان ثبت فایل', 'مرجع قدیمی'],
                    ...files.map((file, index) => {
                        const event = eventFor(file.eventId);
                        const sourceFile = data.files[index];
                        return [
                            file.id, file.name, file.group, sourceFile.file_size, file.status,
                            file.path ? ['..', '..', ...file.path].join('/') : '',
                            file.eventId, event?.body, event?.author_name || (event ? format.role(event) : ''),
                            format.time(event?.created_at), sourceFile.uploader_name, format.time(sourceFile.created_at),
                            sourceFile.legacy_reference,
                        ];
                    })]],
                ['مشاهده‌ها', [['شناسهٔ رویداد', 'مشاهده‌کننده', 'نخستین مشاهده', 'آخرین مشاهده'],
                    ...readers.map(reader => [
                        reader.event_id, reader.user_name, format.time(reader.first_seen_at), format.time(reader.last_seen_at),
                    ])]],
                ['اعلان‌های مرتبط', [['شناسهٔ اعلان', 'شناسهٔ رویداد', 'نوع', 'شرح', 'زمان اعلان', 'زمان خواندن', 'وضعیت'],
                    ...notifications.map(notification => {
                        const event = eventFor(notification.event_id);
                        return [
                            notification.id, notification.event_id, event ? format.eventType(event) : '', event?.body,
                            format.time(notification.created_at), format.time(notification.read_at),
                            notification.read_at ? 'خوانده‌شده' : 'خوانده‌نشده',
                        ];
                    })]],
            ]);
            if (workbook.length < 4 || workbook[0] !== 80 || workbook[1] !== 75 || workbook[2] !== 3 || workbook[3] !== 4) {
                throw new BackupError('فایل اکسل معتبر ساخته نشد. کتابخانهٔ اکسل را بررسی کنید.', { pause: true });
            }
            return workbook;
        },
    });
}
