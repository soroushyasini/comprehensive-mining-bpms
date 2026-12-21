# کامپوننت مشترک انتخاب نامه از مکاتبات EMCORE

## کاربرد

`EmcoreCorrespondenceBrowser` انتخاب‌گر چندفیلدی استاندارد نامه است. همان تجربهٔ کاربری ماژول قراردادها را برای هر ماژول دیگر فراهم می‌کند، با جست‌وجو بر اساس شمارهٔ دبیرخانه، شمارهٔ نامهٔ ورودی، موضوع و سازمان، پیشنهاد سازمان، نوع نامه و دبیرخانه، فیلترهای تاریخ و برچسب، جزئیات نتایج و صفحه‌بندی.

کامپوننت نامهٔ انتخاب‌شده را به فراخواننده برمی‌گرداند. هر ماژول مسئول کنترل دسترسی رکورد مبدأ، ذخیرهٔ پیوند، ممیزی و حذف پیوند خود است. شناسهٔ پایدار `letter.id` مرجع ذخیره‌شدنی است.

## فایل‌ها و وابستگی‌ها

در Panel WebControl، jQuery فعلی ProcessMaker و دارایی‌های زیر را استفاده کنید. ترتیب JavaScript مهم است.

```html
<link rel="stylesheet" href="/emcore_assets/emcore-ui.css">
<link rel="stylesheet" href="/emcore_assets/correspondence-browser.css?v=1">
<script src="/emcore_assets/emcore-ui.js"></script>
<script src="/emcore_assets/correspondence-browser.js?v=1"></script>
```

کامپوننت زیر ریشه‌ای با کلاس `emcore-ui` قرار گیرد. استایل‌های آن در `correspondence-browser.css` هستند و به `contracts.css` یا فایل پنل قراردادها وابستگی ندارند. برای انتخاب سازمان از `EmcoreUI.ParticipantPicker` استفاده می‌شود. انتخاب‌گر قدیمی دو فیلدی `EmcoreCorrespondencePicker.create` نیز برای مصرف‌کنندگان فعلی در فایل جداگانهٔ `correspondence-picker.js` موجود است.

## نمونهٔ استفاده در ماژول دیگر

فرض کنید ماژول مقصد تابع `api(action, payload)` دارد که پاسخ JSON استاندارد EMCORE را برمی‌گرداند. `recordId` شناسهٔ رکورد جاری و `host` یک عنصر DOM یا jQuery در داخل پنل است.

```javascript
const summary = $('<p class="ec-letter-selection" role="status">');
const save = $('<button type="button" class="ec-btn ec-primary">')
    .text('ثبت پیوند').prop('disabled', true);

const picker = EmcoreCorrespondenceBrowser.create({
    embedded: true,
    request: (action, input) => api(action, {
        ...input, record_id: recordId
    }).then(response => response.data),
    onSelect: letter => {
        EmcoreCorrespondenceBrowser.showSelection(summary, letter);
        save.prop('disabled', !letter);
    }
});

$(host).append(picker.host,
    $('<div class="ec-letter-confirm">').append(summary, save));
picker.start();
```

هنگام ثبت، از `picker.getSelection()?.id` استفاده کنید و عملیات ثبت پیوند همان ماژول را فراخوانی کنید. در تغییر رکورد، بستن پنجره یا خروج از بخش، `picker.destroy()` را اجرا کنید. در فرم‌های موجود `embedded: true` مناسب است. برای پنجره‌ای با ارتفاع ثابت، `embedded: false` (پیش‌فرض) امکان جدا نگه‌داشتن اسکرول نتایج را فراهم می‌کند. پنجره و دکمهٔ ذخیره متعلق به ماژول میزبان هستند.

## قرارداد JavaScript

| ورودی یا متد | رفتار |
|---|---|
| `request(action, input)` | Promise یا jQuery Promise با **محتوای `data`** پاسخ؛ مسیر API، شناسهٔ رکورد و token را میزبان تعیین می‌کند |
| `onSelect(letter)` | هنگام انتخاب یک نامه یا پاک شدن انتخاب (`null`) اجرا می‌شود |
| `embedded` | حالت نمایش داخل فرم؛ بدون فرم تو در تو |
| `formatError(error)` | تابع اختیاری تبدیل خطا به پیام فارسی |
| `host` | عنصر jQuery قابل نصب در محل دلخواه |
| `start()` | بارگیری اولیهٔ دبیرخانه‌ها و نتایج؛ اجرای مجدد درخواست جدید ایجاد نمی‌کند |
| `focus()` | فوکوس روی جست‌وجو |
| `getSelection()` | آخرین نامهٔ انتخاب‌شده یا `null` |
| `clearSelection()` | برداشتن انتخاب و فراخوانی `onSelect(null)` |
| `destroy()` | ابطال پاسخ‌های دیررس، آزادکردن انتخاب‌گر سازمان و حذف عنصر |
| `showSelection(element, letter)` | نمایش خلاصهٔ استاندارد انتخاب در عنصر مستقل |

هر نمونهٔ کامپوننت گروه رادیویی و وضعیت جست‌وجوی مستقل دارد. فیلترهای جست‌وجو با `data-letter-filter` نگهداری می‌شوند تا با فیلدهای فرم میزبان تداخل نداشته باشند. انتخاب با صفحه‌بندی یا شروع جست‌وجوی جدید پاک می‌شود تا نتیجهٔ جدید با انتخاب قبلی اشتباه نشود. متن نامه با DOM text نمایش داده می‌شود.

## قرارداد API ماژول میزبان

برای هر ماژول، مسیرهای خواندنی زیر را پس از کنترل نشست، مجوز read ماژول، فعال‌بودن اتصال و دسترسی رکورد مربوط، به helper مشترک `emcore_api/_correspondence.php` هدایت کنید. نام و مجوز ماژول در سمت سرور تعیین شود.

| `action` | helper مشترک | ورودی و خروجی |
|---|---|---|
| `letter_registries` | `emcore_correspondence_registries($actor, $input)` | `term` اختیاری؛ `{items: [{id,name}]}` |
| `letter_organizations` | `emcore_correspondence_organizations($actor, $input)` | `term`؛ `{items: [{id,name}]}` |
| `letter_browse` | `emcore_correspondence_browse($actor, $input)` | `term`, `inbound_number`, `organization_id`, `registry_id`, `type`, `status`, `tag`, `from_date`, `to_date`, `inbound_from`, `inbound_to`, `offset`؛ `{items,more}` |

`actor` شناسهٔ کاربر نشست است. هر `item` در جست‌وجو شامل `id`, `registry_number`, `registry_name`, `subject` و در صورت وجود `type`, `date`, `organization`, `inbound_number`, `inbound_date`, `tag`, `status` است. اندازهٔ صفحه ۲۵ است. اعتبارسنجی تاریخ، عادی‌سازی ورودی‌ها، دسترسی مکاتبات و دسترسی به پایگاه داده توسط helper مشترک انجام می‌شود.

نمونهٔ dispatch در API میزبان (پس از احراز دسترسی ماژول و رکورد)

```php
require_once __DIR__ . '/_correspondence.php';
$actor = emcore_current_user()['USR_UID'];
if (!emcore_correspondence_enabled()) {
    throw new EmcoreHttpException(503, 'اتصال به مکاتبات در دسترس نیست');
}
$handlers = [
    'letter_registries' => 'emcore_correspondence_registries',
    'letter_organizations' => 'emcore_correspondence_organizations',
    'letter_browse' => 'emcore_correspondence_browse',
];
if (isset($handlers[$action])) {
    emcore_json(['success' => true, 'data' => $handlers[$action]($actor, $input)]);
}
```

ثبت پیوند در endpoint موجود ماژول با CSRF، مجوز نوشتن، اعتبارسنجی شناسهٔ نامه با helper `emcore_correspondence_resolve` و ممیزی انجام شود. تنظیمات اتصال به مکاتبات در همان helper و پیکربندی فعلی EMCORE متمرکز است.

## مصرف‌کنندگان و پذیرش

در نسخهٔ ۶٫۱ ماژول قراردادها، پیوند مستقیم نامه، پیوند نامه به مدرک و انتخاب نامه در رویداد صورت‌وضعیت از همین کامپوننت استفاده می‌کنند. توسعهٔ ماژول‌های بعدی صرفاً به تعریف request و عملیات ثبت پیوند آن ماژول نیاز دارد. به‌روزرسانی داده یا مهاجرت SQL برای جابه‌جایی کامپوننت لازم نیست.

از نسخهٔ ۲٫۰ پنل حقوق دولتی، زبانهٔ «پرداخت» نیز از مرورگر مشترک با `embedded: true` استفاده می‌کند. API مقصد `emcore_api/emcore_royalties.php` با `mine_id` و هنگام ویرایش با `id` مکاتبهٔ پرداخت فراخوانی می‌شود. مجوز مستقل `royalties`، تعلق رکورد به معدن فعال و CSRF در سمت سرور بررسی می‌شوند. پیوندها به همراه توضیح در جدول `emcore_royalty_payment_letters` ذخیره و ممیزی می‌شوند. برای نمایش نامه، همان دسترسی شخصی کاربر از طریق `emcore_correspondence_resolve($actor, $letter, true)` بررسی می‌شود. پس از قطع اتصال یا لغو دسترسی، توضیح محلی همراه با وضعیت دسترسی باقی می‌ماند. جزئیات نصب و آزمون در [سند حقوق دولتی](ROYALTIES_MASTER_FA.md) آمده است.

از نسخهٔ ۳٫۰ همین پنل، محاسبه‌نامه‌های قطعی سالانه نیز از مرورگر مشترک استفاده می‌کنند. در درخواست جست‌وجو، `letter_scope=assessment`، `mine_id` و هنگام ویرایش `assessment_id` ارسال می‌شوند. پیوند اختیاری با شناسهٔ پایدار نامه در جدول محاسبه‌نامه ذخیره می‌شود. هنگام ویرایش، نبود `letter_id` به معنی حفظ پیوند قبلی است و مقدار خالی آن برداشتن صریح پیوند است. منطق نمایش امن نامه در `_royalty_correspondence.php` میان پرداخت و محاسبه‌نامه مشترک است.

آزمون مرورگر `tools/test_contracts_archive_browser.js` مسیرهای واقعی قراردادها را روی fixture مستقل پوشش می‌دهد. آزمون `tools/test_correspondence_browser.js` استفادهٔ مستقل و چند نمونه در یک فرم میزبان را بررسی می‌کند.
