<?php

require_once __DIR__ . '/_procurement_workflow_actions.php';
require_once __DIR__ . '/_procurement_backup.php';
require_once __DIR__ . '/_contract_procurement_links.php';

const EMCORE_PROCUREMENT_MODULE = 'procurement_notices';function emcore_procurement_enum($name, $allowed, $required = true)
{
    $value = emcore_string($name, $required, 40);
    if ($value !== null && !in_array($value, $allowed, true)) {
        throw new EmcoreHttpException(422, 'مقدار ورودی نامعتبر است', [$name => 'invalid_value']);
    }
    return $value;
}

function emcore_procurement_page_value($name, $default, $maximum = null)
{
    $raw = isset($_POST[$name]) ? trim((string)$_POST[$name]) : '';
    if ($raw === '') {
        return $default;
    }
    if (!preg_match('/^[1-9][0-9]*$/', $raw)) {
        throw new EmcoreHttpException(422, 'شماره صفحه نامعتبر است', [$name => 'positive_integer_required']);
    }
    $value = (int)$raw;
    return $maximum === null ? $value : min($maximum, $value);
}

function emcore_procurement_bounded_int($name, $default, $minimum, $maximum)
{
    $raw = isset($_POST[$name]) ? trim((string)$_POST[$name]) : '';
    if ($raw === '') {
        return $default;
    }
    if (!preg_match('/^[0-9]{1,10}$/', $raw)) {
        throw new EmcoreHttpException(422, 'عدد واردشده نامعتبر است', [$name => 'integer_required']);
    }
    $value = (int)$raw;
    if ($value < $minimum || $value > $maximum) {
        throw new EmcoreHttpException(422, 'عدد واردشده خارج از بازه مجاز است', [$name => 'out_of_range']);
    }
    return $value;
}

function emcore_procurement_nullable_bool($name)
{
    $raw = isset($_POST[$name]) ? strtolower(trim((string)$_POST[$name])) : '';
    if ($raw === '') {
        return null;
    }
    if (in_array($raw, ['1', 'true', 'yes', 'on'], true)) {
        return 1;
    }
    if (in_array($raw, ['0', 'false', 'no', 'off'], true)) {
        return 0;
    }
    throw new EmcoreHttpException(422, 'مقدار وضعیت تمدید نامعتبر است', [$name => 'nullable_boolean_required']);
}

function emcore_procurement_estimated_amount($name = 'estimated_amount')
{
    $raw = isset($_POST[$name]) ? trim((string)$_POST[$name]) : '';
    if ($raw === '') {
        return null;
    }
    $raw = strtr($raw, [
        '۰' => '0', '۱' => '1', '۲' => '2', '۳' => '3', '۴' => '4',
        '۵' => '5', '۶' => '6', '۷' => '7', '۸' => '8', '۹' => '9',
        '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
        '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
    ]);
    $normalized = str_replace([',', '٬', ' ', "\xC2\xA0"], '', $raw);
    if (!preg_match('/^[0-9]{1,24}$/', $normalized)) {
        throw new EmcoreHttpException(422, 'مبلغ برآوردشده باید یک عدد صحیح نامنفی باشد', [
            $name => 'non_negative_integer_required',
        ]);
    }
    $normalized = ltrim($normalized, '0');
    return $normalized === '' ? '0' : $normalized;
}

function emcore_procurement_search_id($search)
{
    $digits = strtr($search, [
        '۰' => '0', '۱' => '1', '۲' => '2', '۳' => '3', '۴' => '4',
        '۵' => '5', '۶' => '6', '۷' => '7', '۸' => '8', '۹' => '9',
        '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
        '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
    ]);
    $digits = str_replace([',', '٬'], '', $digits);
    if (!preg_match('/^[0-9]+$/D', $digits)) return null;
    $digits = ltrim($digits, '0');
    // Keep BIGINT UNSIGNED IDs as strings: no PHP/JavaScript float conversion.
    if ($digits === '' || strlen($digits) > 20
        || (strlen($digits) === 20 && strcmp($digits, '18446744073709551615') > 0)) return null;
    return $digits;
}

function emcore_procurement_canonical_value($name, $allowed, $before = null)
{
    $value = emcore_string($name, false, 255);
    if ($value === null || in_array($value, $allowed, true) || ($before !== null && $value === $before)) {
        return $value;
    }
    throw new EmcoreHttpException(422, 'مقدار انتخاب‌شده در فهرست مجاز نیست', [
        $name => 'invalid_value',
    ]);
}

function emcore_procurement_classification_tree($db)
{
    $stmt = $db->query(
        "SELECT c.category_id, c.category_name,
                s.subcategory_id, s.subcategory_name,
                p.product_id, p.product_name
         FROM emcore_procurement_categories c
         LEFT JOIN emcore_procurement_subcategories s ON s.category_id = c.category_id
         LEFT JOIN emcore_procurement_products p ON p.subcategory_id = s.subcategory_id
         ORDER BY c.category_id, s.subcategory_id, p.product_id"
    );
    $categories = [];
    foreach ($stmt->fetchAll() as $row) {
        $categoryId = (int)$row['category_id'];
        if (!isset($categories[$categoryId])) {
            $categories[$categoryId] = [
                'id' => $categoryId,
                'name' => $row['category_name'],
                'subcategories' => [],
            ];
        }
        if ($row['subcategory_id'] === null) {
            continue;
        }
        $subcategoryId = (int)$row['subcategory_id'];
        if (!isset($categories[$categoryId]['subcategories'][$subcategoryId])) {
            $categories[$categoryId]['subcategories'][$subcategoryId] = [
                'id' => $subcategoryId,
                'name' => $row['subcategory_name'],
                'products' => [],
            ];
        }
        if ($row['product_id'] !== null) {
            $categories[$categoryId]['subcategories'][$subcategoryId]['products'][] = [
                'id' => (int)$row['product_id'],
                'name' => $row['product_name'],
            ];
        }
    }
    foreach ($categories as &$category) {
        $category['subcategories'] = array_values($category['subcategories']);
    }
    unset($category);
    return array_values($categories);
}

function emcore_procurement_validate_classification($db, $category, $subcategory, $product, $before = null)
{
    if ($category === null && $subcategory === null && $product === null) {
        return;
    }
    $unchangedLegacy = $before !== null
        && $category === ($before['category_name'] ?: null)
        && $subcategory === ($before['subcategory_name'] ?: null)
        && $product === ($before['product_name'] ?: null);

    if ($category === null || ($product !== null && $subcategory === null)) {
        if ($unchangedLegacy) {
            return;
        }
        throw new EmcoreHttpException(422, 'زنجیره گروه، زیرگروه و کالا کامل نیست', [
            'classification' => 'incomplete_hierarchy',
        ]);
    }

    $sql = "SELECT 1
            FROM emcore_procurement_categories c
            LEFT JOIN emcore_procurement_subcategories s
              ON s.category_id = c.category_id AND s.subcategory_name = :subcategory_name
            LEFT JOIN emcore_procurement_products p
              ON p.subcategory_id = s.subcategory_id AND p.product_name = :product_name
            WHERE c.category_name = :category_name
              AND (:subcategory_required = 0 OR s.subcategory_id IS NOT NULL)
              AND (:product_required = 0 OR p.product_id IS NOT NULL)
            LIMIT 1";
    $stmt = $db->prepare($sql);
    $stmt->execute([
        ':category_name' => $category,
        ':subcategory_name' => $subcategory === null ? '' : $subcategory,
        ':product_name' => $product === null ? '' : $product,
        ':subcategory_required' => $subcategory === null ? 0 : 1,
        ':product_required' => $product === null ? 0 : 1,
    ]);
    if (!$stmt->fetchColumn() && !$unchangedLegacy) {
        throw new EmcoreHttpException(422, 'گروه، زیرگروه یا کالای انتخاب‌شده با یکدیگر سازگار نیستند', [
            'classification' => 'invalid_hierarchy',
        ]);
    }
}

function emcore_procurement_jalali_date($db, $name, $required = false)
{
    $value = emcore_string($name, $required, 10);
    if ($value === null) {
        return [null, null];
    }
    if (!preg_match('/^1[34][0-9]{2}\/(0[1-9]|1[0-2])\/([0-2][0-9]|3[01])$/', $value)) {
        throw new EmcoreHttpException(422, 'تاریخ باید با قالب YYYY/MM/DD باشد', [
            $name => 'invalid_jalali_date',
        ]);
    }
    $stmt = $db->prepare('SELECT shamsi_slash_to_gregorian_date(:date_fa)');
    $stmt->execute([':date_fa' => $value]);
    $gregorian = $stmt->fetchColumn();
    if (!$gregorian) {
        throw new EmcoreHttpException(422, 'تاریخ شمسی معتبر نیست', [$name => 'invalid_jalali_date']);
    }
    return [$value, $gregorian];
}

function emcore_procurement_input($db, $before = null)
{
    list($registeredFa, $registeredEn) = emcore_procurement_jalali_date($db, 'registered_on_fa', true);
    list($documentsFa, $documentsEn) = emcore_procurement_jalali_date($db, 'documents_deadline_fa');
    list($responseFa, $responseEn) = emcore_procurement_jalali_date($db, 'response_deadline_fa');
    if ($documentsEn !== null && $responseEn !== null && $documentsEn > $responseEn) {
        throw new EmcoreHttpException(422, 'مهلت دریافت اسناد نمی‌تواند پس از مهلت پاسخ باشد', [
            'documents_deadline_fa' => 'after_response_deadline',
        ]);
    }

    $participationStatus = emcore_procurement_enum('participation_status', [
        'registered', 'interested', 'documents_submitted', 'won', 'lost', 'unknown', 'not_interested', 'withdrawn',
    ]);
    $interestReason = emcore_string('interest_reason', false, 5000);
    if (emcore_pw_enabled()) {
        $fixedStatus = $before === null ? 'registered' : $before['participation_status'];
        if ($participationStatus !== $fixedStatus || ($before && $interestReason !== $before['interest_reason'])) {
            throw new EmcoreHttpException(403, 'تصمیم و وضعیت فقط از بخش اقدامات و پیگیری‌های پنل تغییر می‌کند.');
        }
        $participationStatus = $fixedStatus;
        $interestReason = $before['interest_reason'] ?? null;
    }
    $responsibleUnit = emcore_procurement_canonical_value(
        'responsible_unit',
        ['بازرگانی', 'حفاری', 'اکتشاف', 'محدوده معدنی', 'استخراج'],
        $before === null ? null : $before['responsible_unit']
    );
    $categoryName = emcore_string('category_name', false, 255);
    $subcategoryName = emcore_string('subcategory_name', false, 255);
    $productName = emcore_string('product_name', false, 255);
    $drillingArea = emcore_string('drilling_area', false, 2000);
    if ($responsibleUnit !== 'بازرگانی') {
        $categoryName = null;
        $subcategoryName = null;
        $productName = null;
    } else {
        emcore_procurement_validate_classification(
            $db,
            $categoryName,
            $subcategoryName,
            $productName,
            $before
        );
    }
    if (!in_array($responsibleUnit, ['حفاری', 'محدوده معدنی'], true)) {
        $drillingArea = null;
    }
    $estimatedAmount = emcore_procurement_estimated_amount();
    $currency = emcore_procurement_canonical_value(
        'currency',
        ['تومان', 'ریال', 'دلار', 'یورو', 'درهم'],
        $before === null ? null : $before['currency']
    );
    if ($estimatedAmount !== null && !in_array($currency, ['تومان', 'ریال', 'دلار', 'یورو', 'درهم'], true)) {
        throw new EmcoreHttpException(422, 'واحد پول معتبر مبلغ برآوردشده را انتخاب کنید', [
            'currency' => 'canonical_value_required_with_estimated_amount',
        ]);
    }
    $deliveryTerm = emcore_procurement_canonical_value(
        'delivery_term',
        ['FOB', 'EXW', 'FAS', 'FCA', 'DDP', 'CFR', 'FOT'],
        $before === null ? null : $before['delivery_term']
    );

    return [
        ':notice_type' => emcore_procurement_enum('notice_type', ['tender', 'auction']),
        ':source_name' => emcore_string('source_name', false, 255),
        ':supplier_name' => emcore_string('supplier_name', false, 255),
        ':title' => emcore_string('title', true, 1000),
        ':quantity_text' => emcore_string('quantity_text', false, 255),
        ':reference_number' => emcore_string('reference_number', false, 255),
        ':amount_text' => emcore_string('amount_text', false, 255),
        ':estimated_amount' => $estimatedAmount,
        ':currency' => $currency,
        ':contracting_authority' => emcore_string('contracting_authority', false, 255),
        ':submission_method' => emcore_procurement_enum(
            'submission_method',
            ['physical', 'online', 'other'],
            false
        ),
        ':delivery_term' => $deliveryTerm,
        ':primary_guarantee' => emcore_string('primary_guarantee', false, 255),
        ':registered_on_fa' => $registeredFa,
        ':registered_on_en' => $registeredEn,
        ':documents_deadline_fa' => $documentsFa,
        ':documents_deadline_en' => $documentsEn,
        ':response_deadline_fa' => $responseFa,
        ':response_deadline_en' => $responseEn,
        ':alert_lead_days' => emcore_procurement_bounded_int('alert_lead_days', 5, 0, 365),
        ':responsible_unit' => $responsibleUnit,
        ':category_name' => $categoryName,
        ':subcategory_name' => $subcategoryName,
        ':product_name' => $productName,
        ':drilling_area' => $drillingArea,
        ':participation_status' => $participationStatus,
        ':interest_reason' => $interestReason,
        ':is_extended' => emcore_procurement_nullable_bool('is_extended'),
    ];
}

function emcore_procurement_select_columns($includeFavorite = false)
{
    $workflowColumns = emcore_pw_enabled() ? "p.owner_usr_uid,p.manager_usr_uid,p.workflow_history_only,
        (SELECT app_uid FROM emcore_procurement_workflows WHERE procurement_id=p.id) AS app_uid,
        (SELECT workflow_stage FROM emcore_procurement_workflows WHERE procurement_id=p.id) AS workflow_stage,
        (SELECT last_del_index FROM emcore_procurement_workflows WHERE procurement_id=p.id) AS last_del_index,
        COALESCE((SELECT sync_state FROM emcore_procurement_workflows WHERE procurement_id=p.id),'ready') AS sync_state,
        (SELECT pending_result FROM emcore_procurement_workflows WHERE procurement_id=p.id) AS pending_result," : '';
    $favoriteColumns = $includeFavorite ? "EXISTS (SELECT 1 FROM emcore_procurement_favorites fav
        WHERE fav.procurement_id=p.id AND fav.usr_uid=:favorite_actor) AS is_favorite," : '';
    return $workflowColumns . $favoriteColumns . "p.id, p.legacy_source_id, p.record_origin, p.notice_type,
            p.source_name, p.supplier_name, p.title, p.quantity_text,
            p.reference_number, p.amount_text, p.estimated_amount, p.currency,
            p.contracting_authority, p.submission_method, p.delivery_term,
            p.primary_guarantee, p.secondary_guarantee,
            p.registered_on_fa, p.registered_on_en,
            p.documents_deadline_fa, p.documents_deadline_en,
            p.response_deadline_fa, p.response_deadline_en,
            p.alert_lead_days, p.responsible_unit,
            p.category_name, p.subcategory_name, p.product_name, p.drilling_area,
            p.participation_status, p.follow_up_stage, p.interest_reason, p.is_extended,
            p.created_by_usr_uid, p.updated_by_usr_uid,
            p.created_at, p.updated_at, p.deleted_at, p.lock_version,
            CASE
                WHEN p.response_deadline_en IS NULL THEN NULL
                ELSE DATEDIFF(p.response_deadline_en, CURDATE())
            END AS days_left,
            CASE
                WHEN p.response_deadline_en IS NULL THEN 'no_deadline'
                WHEN p.response_deadline_en < CURDATE() THEN 'expired'
                WHEN DATEDIFF(p.response_deadline_en, CURDATE()) <= p.alert_lead_days THEN 'urgent'
                ELSE 'open'
            END AS deadline_state";
}

function emcore_procurement_row($db, $id, $forUpdate = false, $includeDeleted = false, $includeFavorite = false)
{
    $scope = emcore_pw_scope();
    $sql = 'SELECT ' . emcore_procurement_select_columns($includeFavorite)
        . ' FROM emcore_procurement_notices p WHERE p.id = :id'
        . ($includeDeleted ? '' : ' AND p.deleted_at IS NULL')
        . ' AND ' . $scope['sql']
        . ' LIMIT 1' . ($forUpdate ? ' FOR UPDATE' : '');
    $stmt = $db->prepare($sql);
    $params = $scope['params'] + [':id' => $id];
    if ($includeFavorite) $params[':favorite_actor'] = emcore_current_user()['USR_UID'];
    $stmt->execute($params);
    return $stmt->fetch() ?: null;
}

function emcore_procurement_files($db, $procurementId)
{
    $stmt = $db->prepare(
        "SELECT id, procurement_id, file_role, record_origin, original_filename,
                extension, mime_type, file_size, sha256, legacy_reference,
                uploaded_by_usr_uid, created_at,
                CASE WHEN record_origin = 'managed' THEN 1 ELSE 0 END AS is_downloadable
         FROM emcore_procurement_files
         WHERE procurement_id = :procurement_id AND deleted_at IS NULL AND file_role <> 'activity_attachment'
         ORDER BY file_role, created_at DESC, id DESC"
    );
    $stmt->execute([':procurement_id' => $procurementId]);
    return $stmt->fetchAll();
}

function emcore_procurement_file_row($db, $id, $forUpdate = false, $internal = false)
{
    $scope = emcore_pw_scope();
    $columns = "f.id, f.procurement_id, f.file_role, f.record_origin,
                f.original_filename, f.extension, f.mime_type, f.file_size,
                f.sha256, f.legacy_reference, f.uploaded_by_usr_uid, f.created_at";
    if ($internal) {
        $columns .= ', f.stored_filename, f.storage_path';
    }
    $sql = "SELECT {$columns}
            FROM emcore_procurement_files f
            JOIN emcore_procurement_notices p
              ON p.id = f.procurement_id AND p.deleted_at IS NULL
            WHERE f.id = :id AND f.deleted_at IS NULL
            AND {$scope['sql']} LIMIT 1" . ($forUpdate ? ' FOR UPDATE' : '');
    $stmt = $db->prepare($sql);
    $stmt->execute($scope['params'] + [':id' => $id]);
    return $stmt->fetch() ?: null;
}

function emcore_procurement_distinct_lookup($db, $column, $limit = 200)
{
    $allowed = [
        'source_name', 'contracting_authority', 'responsible_unit',
        'category_name', 'subcategory_name', 'product_name', 'currency',
        'delivery_term', 'primary_guarantee', 'secondary_guarantee',
    ];
    if (!in_array($column, $allowed, true)) {
        throw new RuntimeException('Unknown procurement lookup column.');
    }
    $scope = emcore_pw_scope();
    $stmt = $db->prepare(
        "SELECT DISTINCT {$column} AS value
         FROM emcore_procurement_notices p
         WHERE deleted_at IS NULL AND {$scope['sql']} AND {$column} IS NOT NULL AND {$column} <> ''
         ORDER BY {$column}
         LIMIT " . (int)$limit
    );
    $stmt->execute($scope['params']);
    return $stmt->fetchAll(PDO::FETCH_COLUMN);
}

$backupActions = ['backup_manifest', 'backup_record', 'backup_file'];
$action = emcore_action(array_merge([
    'lookups', 'list', 'get', 'download_file',
    'create', 'update', 'upload_file', 'delete_file', 'delete', 'set_favorite',
    'linked_list','link_candidates','link_add','link_remove',
], emcore_pw_actions(), $backupActions));
$capabilityMap = [
    'lookups' => 'read',
    'list' => 'read',
    'get' => 'read',
    'download_file' => 'read',
    'create' => 'create',
    'update' => 'update',
    'upload_file' => 'update',
    'delete_file' => 'delete',
    'delete' => 'delete',
    'set_favorite' => 'read',
    'link_add'=>'update','link_remove'=>'update',
];
emcore_require_permission(EMCORE_PROCUREMENT_MODULE, $capabilityMap[$action] ?? 'read');
$db = emcore_db();
if (emcore_pw_enabled()) emcore_pw_user_role();
if (in_array($action, $backupActions, true)) emcore_procurement_backup_dispatch($db, $action);
if (in_array($action, emcore_pw_actions(), true)) emcore_pw_dispatch($db, $action);

if (in_array($action,['linked_list','link_candidates','link_add','link_remove'],true)) {
    $data=emcore_cp_dispatch('procurement',$action,ct_id($_POST['id'] ?? null),$_POST);
    emcore_json(['success'=>true,'data'=>$data]);
}

if ($action === 'download_file') {
    $fileId = emcore_positive_id('file_id');
    $file = emcore_procurement_file_row($db, $fileId, false, true);
    if (!$file) {
        throw new EmcoreHttpException(404, 'فایل یافت نشد');
    }
    emcore_procurement_send_download($file);
}

if ($action === 'lookups') {
    $lookups = [];
    foreach ([
        'source_name', 'contracting_authority', 'responsible_unit',
        'category_name', 'subcategory_name', 'product_name', 'currency',
        'delivery_term', 'primary_guarantee',
    ] as $column) {
        $lookups[$column] = emcore_procurement_distinct_lookup($db, $column);
    }
    $lookups['contract_links_enabled'] = emcore_cp_available();
    $lookups['notice_types'] = ['tender', 'auction'];
    $lookups['submission_methods'] = ['physical', 'online', 'other'];
    $lookups['participation_statuses'] = [
        'registered', 'interested', 'documents_submitted', 'won', 'lost', 'not_interested', 'withdrawn',
    ];
    $lookups['follow_up_stages'] = emcore_procurement_follow_up_stages();
    $lookups['today_gregorian'] = $db->query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d')")->fetchColumn();
    $lookups['classification_tree'] = emcore_procurement_classification_tree($db);
    $lookups['responsible_unit_options'] = ['بازرگانی', 'حفاری', 'اکتشاف', 'محدوده معدنی', 'استخراج'];
    $lookups['delivery_term_options'] = ['FOB', 'EXW', 'FAS', 'FCA', 'DDP', 'CFR', 'FOT'];
    $lookups['currency_options'] = ['تومان', 'ریال', 'دلار', 'یورو', 'درهم'];
    $lookups['storage_ready'] = emcore_procurement_storage_ready();
    $lookups['max_upload_bytes'] = emcore_procurement_max_upload_bytes();
    $lookups['allowed_extensions'] = emcore_procurement_allowed_extensions();
    if (emcore_procurement_backup_allowed()) {
        $lookups['local_backup'] = ['source' => emcore_procurement_backup_source($db)];
    }
    emcore_json([
        'success' => true,
        'data' => $lookups,
        'csrf_token' => emcore_csrf_token(),
        'permissions' => emcore_module_permissions(EMCORE_PROCUREMENT_MODULE),
        'workflow_permissions' => emcore_pw_permissions(),
    ]);
}

if ($action === 'list') {
    $scope = emcore_pw_scope();
    $where = ['p.deleted_at IS NULL', $scope['sql']];
    $params = $scope['params'];
    $favoritesOnly = emcore_string('favorites_only', false, 1);
    if ($favoritesOnly !== null && !in_array($favoritesOnly, ['0', '1'], true)) {
        throw new EmcoreHttpException(422, 'فیلتر نشان‌شده‌ها معتبر نیست.');
    }
    if ($favoritesOnly === '1') {
        $where[] = 'EXISTS (SELECT 1 FROM emcore_procurement_favorites fav WHERE fav.procurement_id=p.id AND fav.usr_uid=:favorite_filter_actor)';
        $params[':favorite_filter_actor'] = emcore_current_user()['USR_UID'];
    }
    if (emcore_pw_enabled()) {
        $queue = emcore_procurement_enum('workflow_queue', ['pending_review','follow_up','result_review','new_events','history'], false);
        if ($queue === 'history') $where[] = 'p.workflow_history_only=1';
        elseif ($queue === 'pending_review') $where[] = "p.workflow_history_only=0 AND p.participation_status='registered' AND NOT EXISTS (SELECT 1 FROM emcore_procurement_workflows w WHERE w.procurement_id=p.id)";
        elseif ($queue === 'follow_up' || $queue === 'result_review') {
            $where[] = 'EXISTS (SELECT 1 FROM emcore_procurement_workflows w WHERE w.procurement_id=p.id AND w.workflow_stage=:queue_stage)';
            $params[':queue_stage'] = $queue;
        } elseif ($queue === 'new_events') {
            $where[] = 'EXISTS (SELECT 1 FROM emcore_procurement_events e WHERE e.procurement_id=p.id AND e.actor_usr_uid<>:queue_actor AND NOT EXISTS (SELECT 1 FROM emcore_procurement_event_reads r WHERE r.event_id=e.id AND r.usr_uid=:queue_reader))';
            $params[':queue_actor'] = $params[':queue_reader'] = emcore_current_user()['USR_UID'];
        }
    }

    $noticeType = emcore_procurement_enum('notice_type', ['tender', 'auction'], false);
    if ($noticeType !== null) {
        $where[] = 'p.notice_type = :notice_type';
        $params[':notice_type'] = $noticeType;
    }
    $participationStatus = emcore_procurement_enum('participation_status', [
        'registered', 'interested', 'documents_submitted', 'won', 'lost', 'not_interested', 'withdrawn',
    ], false);
    if ($participationStatus !== null) {
        $where[] = 'p.participation_status = :participation_status';
        $params[':participation_status'] = $participationStatus;
    }
    $stageFilter = emcore_procurement_enum('follow_up_stage', array_merge(array_keys(emcore_procurement_follow_up_stages()), ['unassigned']), false);
    if ($stageFilter === 'unassigned') $where[] = 'p.follow_up_stage IS NULL';
    elseif ($stageFilter !== null) { $where[] = 'p.follow_up_stage = :follow_up_stage'; $params[':follow_up_stage'] = $stageFilter; }
    $responsibleUnit = emcore_string('responsible_unit', false, 64);
    if ($responsibleUnit !== null) {
        $where[] = 'p.responsible_unit = :responsible_unit';
        $params[':responsible_unit'] = $responsibleUnit;
    }
    $sourceName = emcore_string('source_name', false, 255);
    if ($sourceName !== null) {
        $where[] = 'p.source_name = :source_name';
        $params[':source_name'] = $sourceName;
    }

    list(, $registeredOnEnFilter) = emcore_procurement_jalali_date($db, 'registered_on_fa', false);
    if ($registeredOnEnFilter !== null) {
        $where[] = 'p.registered_on_en = :registered_on_en_filter';
        $params[':registered_on_en_filter'] = $registeredOnEnFilter;
    }

    $deadlineState = emcore_procurement_enum(
        'deadline_state',
        ['open', 'urgent', 'expired', 'no_deadline'],
        false
    );
    if ($deadlineState === 'open') {
        $where[] = 'p.response_deadline_en IS NOT NULL'
            . ' AND DATEDIFF(p.response_deadline_en, CURDATE()) > p.alert_lead_days';
    } elseif ($deadlineState === 'urgent') {
        $where[] = 'p.response_deadline_en IS NOT NULL'
            . ' AND DATEDIFF(p.response_deadline_en, CURDATE()) BETWEEN 0 AND p.alert_lead_days';
    } elseif ($deadlineState === 'expired') {
        $where[] = 'p.response_deadline_en < CURDATE()';
    } elseif ($deadlineState === 'no_deadline') {
        $where[] = 'p.response_deadline_en IS NULL';
    }

    $searchId = null;
    $search = emcore_string('search', false, 150);
    if ($search !== null) {
        $searchId = emcore_procurement_search_id($search);
        $searchCondition = '(p.title LIKE :search_title'
            . ' OR p.reference_number LIKE :search_reference'
            . ' OR p.contracting_authority LIKE :search_authority'
            . ' OR p.source_name LIKE :search_source'
            . ' OR p.supplier_name LIKE :search_supplier'
            . ' OR p.category_name LIKE :search_category'
            . ' OR p.product_name LIKE :search_product)';
        if ($searchId !== null) {
            $searchCondition = '(p.id = CAST(:search_id AS UNSIGNED) OR ' . $searchCondition . ')';
            $params[':search_id'] = $searchId;
        }
        $where[] = $searchCondition;
        foreach ([
            ':search_title', ':search_reference', ':search_authority', ':search_source',
            ':search_supplier', ':search_category', ':search_product',
        ] as $placeholder) {
            $params[$placeholder] = '%' . $search . '%';
        }
    }

    $page = emcore_procurement_page_value('page', 1);
    $pageSize = emcore_procurement_page_value('page_size', 25, 100);
    $offset = ($page - 1) * $pageSize;
    $whereSql = implode(' AND ', $where);

    $sortBy = isset($_POST['sort_by']) ? trim((string)$_POST['sort_by']) : 'id';
    $sortColumns = [
        'response_deadline' => 'p.response_deadline_en IS NULL, p.response_deadline_en',
        'days_left' => 'p.response_deadline_en IS NULL, p.response_deadline_en',
        'registered_on' => 'p.registered_on_en',
        'created_at' => 'p.created_at',
        'title' => 'p.title',
        'notice_type' => 'p.notice_type',
        'contracting_authority' => 'p.contracting_authority IS NULL, p.contracting_authority',
        'responsible_unit' => 'p.responsible_unit IS NULL, p.responsible_unit',
        'participation_status' => 'p.participation_status',
        'follow_up_stage' => 'p.follow_up_stage',
        'file_count' => 'file_count',
        'id' => 'p.id',
    ];
    if (!isset($sortColumns[$sortBy])) {
        throw new EmcoreHttpException(422, 'مرتب‌سازی نامعتبر است', ['sort_by' => 'invalid_value']);
    }
    $sortOrder = isset($_POST['sort_order']) ? strtolower(trim((string)$_POST['sort_order'])) : 'desc';
    if (!in_array($sortOrder, ['asc', 'desc'], true)) {
        throw new EmcoreHttpException(422, 'جهت مرتب‌سازی نامعتبر است', ['sort_order' => 'invalid_value']);
    }

    $count = $db->prepare("SELECT COUNT(*) FROM emcore_procurement_notices p WHERE {$whereSql}");
    $count->execute($params);
    $total = (int)$count->fetchColumn();

    $listParams = $params + [':favorite_actor' => emcore_current_user()['USR_UID']];
    $searchPriority = '';
    if ($searchId !== null) {
        // The exact ID must not disappear onto a later page of text matches.
        $searchPriority = 'CASE WHEN p.id = CAST(:search_id_order AS UNSIGNED) THEN 0 ELSE 1 END, ';
        $listParams[':search_id_order'] = $searchId;
    }
    $stmt = $db->prepare(
        'SELECT ' . emcore_procurement_select_columns(true) . ",
                (SELECT COUNT(*)
                 FROM emcore_procurement_files f
                 WHERE f.procurement_id = p.id AND f.deleted_at IS NULL) AS file_count
         FROM emcore_procurement_notices p
         WHERE {$whereSql}
         ORDER BY " . $searchPriority . $sortColumns[$sortBy] . ' ' . strtoupper($sortOrder)
            . ', p.id DESC LIMIT ' . (int)$pageSize . ' OFFSET ' . (int)$offset
    );
    $stmt->execute($listParams);

    $rows = $stmt->fetchAll();
    if (emcore_pw_enabled()) foreach ($rows as &$row) $row['workflow_permissions'] = emcore_pw_permissions($row);
    unset($row);
    $summaryStmt = $db->prepare(
        "SELECT COUNT(*) AS total,
                COALESCE(SUM(notice_type = 'tender'), 0) AS tender_count,
                COALESCE(SUM(notice_type = 'auction'), 0) AS auction_count,
                COALESCE(SUM(response_deadline_en < CURDATE()), 0) AS expired_count,
                COALESCE(SUM(response_deadline_en IS NOT NULL
                    AND DATEDIFF(response_deadline_en, CURDATE()) BETWEEN 0 AND alert_lead_days), 0)
                    AS urgent_count,
                COALESCE(SUM(participation_status = 'interested'), 0) AS interested_count,
                COALESCE(SUM(participation_status = 'won'), 0) AS won_count
         FROM emcore_procurement_notices p
         WHERE deleted_at IS NULL AND {$scope['sql']}"
    );
    $summaryStmt->execute($scope['params']);
    $summary = $summaryStmt->fetch();

    emcore_json([
        'success' => true,
        'data' => $rows,
        'summary' => $summary,
        'pagination' => [
            'page' => $page,
            'page_size' => $pageSize,
            'total' => $total,
            'total_pages' => max(1, (int)ceil($total / $pageSize)),
        ],
        'csrf_token' => emcore_csrf_token(),
        'permissions' => emcore_module_permissions(EMCORE_PROCUREMENT_MODULE),
    ]);
}

if ($action === 'get') {
    $id = emcore_positive_id('id');
    $notice = emcore_procurement_row($db, $id, false, false, true);
    if (!$notice) {
        throw new EmcoreHttpException(404, 'مناقصه یا مزایده یافت نشد');
    }
    $notice['files'] = emcore_procurement_files($db, $id);
    if (emcore_pw_enabled()) $notice['workflow'] = emcore_pw_workflow($db, $notice);
    emcore_json(['success' => true, 'data' => $notice]);
}

emcore_require_csrf();
$actor = emcore_current_user();

if ($action === 'set_favorite') {
    $id = emcore_positive_id('id');
    $favorite = emcore_string('is_favorite', true, 1);
    if (!in_array($favorite, ['0', '1'], true)) throw new EmcoreHttpException(422, 'وضعیت نشان معتبر نیست.');
    $db->beginTransaction();
    try {
        if (!emcore_procurement_row($db, $id, true)) throw new EmcoreHttpException(404, 'فراخوان یافت نشد یا دسترسی ندارید.');
        if ($favorite === '1') {
            $stmt = $db->prepare('INSERT INTO emcore_procurement_favorites (usr_uid,procurement_id) VALUES (:actor,:id) ON DUPLICATE KEY UPDATE created_at=created_at');
        } else {
            $stmt = $db->prepare('DELETE FROM emcore_procurement_favorites WHERE usr_uid=:actor AND procurement_id=:id');
        }
        $stmt->execute([':actor' => $actor['USR_UID'], ':id' => $id]);
        $db->commit();
        emcore_json(['success' => true, 'data' => ['id' => $id, 'is_favorite' => $favorite === '1']]);
    } catch (Throwable $exception) {
        if ($db->inTransaction()) $db->rollBack();
        throw $exception;
    }
}

if ($action === 'delete') {
    $id = emcore_positive_id('id');
    $db->beginTransaction();
    try {
        $before = emcore_procurement_row($db, $id, true);
        if (!$before) {
            throw new EmcoreHttpException(404, 'مناقصه یا مزایده یافت نشد');
        }
        emcore_pw_assert_edit($db, $id, true);
        if (emcore_pw_enabled()) emcore_pw_version($before, emcore_positive_id('lock_version'));
        $stmt = $db->prepare(
            "UPDATE emcore_procurement_notices
             SET deleted_at = NOW(), updated_at = NOW(),
                 updated_by_usr_uid = :updated_by_usr_uid,
                 lock_version = lock_version + 1
             WHERE id = :id AND deleted_at IS NULL"
        );
        $stmt->execute([':updated_by_usr_uid' => $actor['USR_UID'], ':id' => $id]);
        $after = emcore_procurement_row($db, $id, false, true);
        emcore_audit(EMCORE_PROCUREMENT_MODULE, 'delete', 'procurement_notice', $id, $before, $after);
        $db->commit();
        emcore_json(['success' => true]);
    } catch (Throwable $exception) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $exception;
    }
}

if ($action === 'delete_file') {
    $fileId = emcore_positive_id('file_id');
    $db->beginTransaction();
    try {
        $before = emcore_procurement_file_row($db, $fileId, true);
        if (!$before) {
            throw new EmcoreHttpException(404, 'فایل یافت نشد');
        }
        if ($before['file_role'] === 'activity_attachment') throw new EmcoreHttpException(403, 'پیوست منتشرشده قابل حذف نیست؛ اصلاحیه ثبت کنید.');
        emcore_pw_assert_edit($db, $before['procurement_id']);
        $db->prepare('UPDATE emcore_procurement_files SET deleted_at = NOW() WHERE id = :id')
            ->execute([':id' => $fileId]);
        $after = $before;
        $after['deleted_at'] = date('Y-m-d H:i:s');
        emcore_audit(
            EMCORE_PROCUREMENT_MODULE,
            'delete',
            'procurement_file',
            $fileId,
            $before,
            $after
        );
        if (emcore_pw_enabled()) {
            $notice = emcore_pw_record($db, $before['procurement_id'], true);
            emcore_pw_event($db, $notice, $actor['USR_UID'], 'operator', 'file_deleted',
                'مدرک از فهرست فعال حذف شد: ' . $before['original_filename'], bin2hex(random_bytes(16)),
                null, ['file_id' => $fileId]);
        }
        $db->commit();
        emcore_json(['success' => true]);
    } catch (Throwable $exception) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $exception;
    }
}

if ($action === 'upload_file') {
    $procurementId = emcore_positive_id('procurement_id');
    $fileRole = emcore_procurement_enum('file_role', ['notice_document', 'final_submission']);
    $file = null;
    $db->beginTransaction();
    try {
        $notice = emcore_procurement_row($db, $procurementId, true);
        if (!$notice) {
            throw new EmcoreHttpException(404, 'مناقصه یا مزایده یافت نشد');
        }
        emcore_pw_assert_edit($db, $procurementId);
        $file = emcore_procurement_store_upload('file', $procurementId);
        $stmt = $db->prepare(
            "INSERT INTO emcore_procurement_files
                (procurement_id, file_role, record_origin, original_filename,
                 stored_filename, storage_path, extension, mime_type, file_size,
                 sha256, uploaded_by_usr_uid)
             VALUES
                (:procurement_id, :file_role, 'managed', :original_filename,
                 :stored_filename, :storage_path, :extension, :mime_type, :file_size,
                 :sha256, :uploaded_by_usr_uid)"
        );
        $stmt->execute([
            ':procurement_id' => $procurementId,
            ':file_role' => $fileRole,
            ':original_filename' => $file['original_filename'],
            ':stored_filename' => $file['stored_filename'],
            ':storage_path' => $file['storage_path'],
            ':extension' => $file['extension'],
            ':mime_type' => $file['mime_type'],
            ':file_size' => $file['file_size'],
            ':sha256' => $file['sha256'],
            ':uploaded_by_usr_uid' => $actor['USR_UID'],
        ]);
        $fileId = (int)$db->lastInsertId();
        $after = emcore_procurement_file_row($db, $fileId);
        emcore_audit(
            EMCORE_PROCUREMENT_MODULE,
            'create',
            'procurement_file',
            $fileId,
            null,
            $after,
            ['procurement_id' => $procurementId, 'file_role' => $fileRole]
        );
        if (emcore_pw_enabled()) emcore_pw_event($db,$notice,$actor['USR_UID'],emcore_pw_user_role(),'file_uploaded','مدرک فراخوان افزوده شد: '.$file['original_filename'],emcore_audit_request_id(),null,['file_id'=>$fileId]);
        $db->commit();
        emcore_json(['success' => true, 'id' => $fileId, 'data' => $after], 201);
    } catch (Throwable $exception) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        emcore_procurement_remove_failed_upload($file);
        throw $exception;
    }
}

$db->beginTransaction();
try {
    $publicationRequest = emcore_pw_enabled() ? emcore_pw_request_id() : emcore_audit_request_id();
    if (emcore_pw_enabled() && $action === 'create') {
        // Before a notice ID exists, serialize retries by the stable request ID.
        // The non-persistent PDO connection releases this advisory lock on exit.
        $requestLock=$db->prepare('SELECT GET_LOCK(:name,5)');
        $requestLock->execute([':name'=>'emcore_pw_create_'.$publicationRequest]);
        if((int)$requestLock->fetchColumn()!==1)throw new EmcoreHttpException(409,'درخواست ثبت قبلی هنوز در حال اجراست؛ دوباره تلاش کنید.');
    }
    $submission = $_POST;
    unset($submission['csrf_token']);
    ksort($submission);
    $submissionHash = hash('sha256',emcore_audit_json($submission));
    if (emcore_pw_enabled()) {
        $replay = $db->prepare('SELECT procurement_id,actor_usr_uid,after_data FROM emcore_procurement_events WHERE request_id=:request');
        $replay->execute([':request'=>$publicationRequest]); $event = $replay->fetch();
        if ($event) {
            if ($event['actor_usr_uid']!==$actor['USR_UID'] || (json_decode($event['after_data'],true)['submission_hash']??'')!==$submissionHash) throw new EmcoreHttpException(409,'شناسهٔ درخواست برای دادهٔ دیگری استفاده شده است.');
            $saved=emcore_procurement_row($db,$event['procurement_id']);
            if (!$saved) throw new EmcoreHttpException(404,'فراخوان یافت نشد.');
            $db->commit();emcore_json(['success'=>true,'id'=>(int)$saved['id'],'data'=>$saved,'replayed'=>true]);
        }
    }
    if ($action === 'create') {
        if (emcore_pw_enabled() && emcore_pw_user_role() !== 'operator') throw new EmcoreHttpException(403, 'ثبت فراخوان فقط برای اپراتور مجاز است.');
        $input = emcore_procurement_input($db);
        $stmt = $db->prepare(
            "INSERT INTO emcore_procurement_notices
                (record_origin, notice_type, source_name, supplier_name, title,
                 quantity_text, reference_number, amount_text, estimated_amount, currency,
                 contracting_authority, submission_method, delivery_term,
                 primary_guarantee,
                 registered_on_fa, registered_on_en,
                 documents_deadline_fa, documents_deadline_en,
                 response_deadline_fa, response_deadline_en, alert_lead_days,
                 responsible_unit, category_name, subcategory_name, product_name,
                 drilling_area, participation_status, follow_up_stage, interest_reason, is_extended,
                 created_by_usr_uid, updated_by_usr_uid)
             VALUES
                ('managed', :notice_type, :source_name, :supplier_name, :title,
                 :quantity_text, :reference_number, :amount_text, :estimated_amount, :currency,
                 :contracting_authority, :submission_method, :delivery_term,
                 :primary_guarantee,
                 :registered_on_fa, :registered_on_en,
                 :documents_deadline_fa, :documents_deadline_en,
                 :response_deadline_fa, :response_deadline_en, :alert_lead_days,
                 :responsible_unit, :category_name, :subcategory_name, :product_name,
                 :drilling_area, :participation_status, 'registered', :interest_reason, :is_extended,
                 :created_by_usr_uid, :updated_by_usr_uid)"
        );
        $input[':created_by_usr_uid'] = $actor['USR_UID'];
        $input[':updated_by_usr_uid'] = $actor['USR_UID'];
        $stmt->execute($input);
        $id = (int)$db->lastInsertId();
        if (emcore_pw_enabled()) {
            $db->prepare('UPDATE emcore_procurement_notices SET owner_usr_uid=:owner,manager_usr_uid=:manager,workflow_history_only=0 WHERE id=:id')
                ->execute([':owner'=>emcore_pw_settings()['operator'],':manager'=>emcore_pw_settings()['manager'],':id'=>$id]);
        }
        $after = emcore_procurement_row($db, $id);
        emcore_audit(EMCORE_PROCUREMENT_MODULE, 'create', 'procurement_notice', $id, null, $after);
        if (emcore_pw_enabled()) emcore_pw_event($db,$after,$actor['USR_UID'],'operator','registered','فراخوان برای بررسی اولیه ثبت شد.',$publicationRequest,null,['submission_hash'=>$submissionHash]);
        $db->commit();
        emcore_json(['success' => true, 'id' => $id, 'data' => $after], 201);
    }

    $id = emcore_positive_id('id');
    $expectedVersion = emcore_procurement_bounded_int('lock_version', null, 1, 2147483647);
    if ($expectedVersion === null) {
        throw new EmcoreHttpException(422, 'نسخه رکورد الزامی است', ['lock_version' => 'required']);
    }
    $before = emcore_procurement_row($db, $id, true);
    emcore_pw_assert_edit($db, $id);
    if (!$before) {
        throw new EmcoreHttpException(404, 'مناقصه یا مزایده یافت نشد');
    }
    if ((int)$before['lock_version'] !== $expectedVersion) {
        throw new EmcoreHttpException(409, 'این رکورد توسط کاربر دیگری تغییر کرده است؛ دوباره بارگذاری کنید', [
            'lock_version' => 'stale',
            'current_version' => (int)$before['lock_version'],
        ]);
    }

    $input = emcore_procurement_input($db, $before);
    if ($input[':notice_type'] !== 'tender' && $before['notice_type'] === 'tender' && emcore_cp_schema_ready()
        && ct_one('SELECT 1 FROM emcore_contract_procurement_links WHERE procurement_id=? AND unlinked_at IS NULL LIMIT 1',[$id])) {
        ct_fail(409,'پیش از تغییر نوع فراخوان، پیوند قراردادها را بردارید');
    }
    $input[':updated_by_usr_uid'] = $actor['USR_UID'];
    $input[':id'] = $id;
    $input[':lock_version'] = $expectedVersion;
    $stmt = $db->prepare(
        "UPDATE emcore_procurement_notices SET
            notice_type = :notice_type,
            source_name = :source_name,
            supplier_name = :supplier_name,
            title = :title,
            quantity_text = :quantity_text,
            reference_number = :reference_number,
            amount_text = :amount_text,
            estimated_amount = :estimated_amount,
            currency = :currency,
            contracting_authority = :contracting_authority,
            submission_method = :submission_method,
            delivery_term = :delivery_term,
            primary_guarantee = :primary_guarantee,
            registered_on_fa = :registered_on_fa,
            registered_on_en = :registered_on_en,
            documents_deadline_fa = :documents_deadline_fa,
            documents_deadline_en = :documents_deadline_en,
            response_deadline_fa = :response_deadline_fa,
            response_deadline_en = :response_deadline_en,
            alert_lead_days = :alert_lead_days,
            responsible_unit = :responsible_unit,
            category_name = :category_name,
            subcategory_name = :subcategory_name,
            product_name = :product_name,
            drilling_area = :drilling_area,
            participation_status = :participation_status,
            interest_reason = :interest_reason,
            is_extended = :is_extended,
            updated_by_usr_uid = :updated_by_usr_uid,
            updated_at = NOW(),
            lock_version = lock_version + 1
         WHERE id = :id AND deleted_at IS NULL AND lock_version = :lock_version"
    );
    $stmt->execute($input);
    if ($stmt->rowCount() !== 1) {
        throw new EmcoreHttpException(409, 'رکورد هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید');
    }
    $after = emcore_procurement_row($db, $id);
    emcore_audit(EMCORE_PROCUREMENT_MODULE, 'update', 'procurement_notice', $id, $before, $after);
    if (emcore_pw_enabled()) {
        $changed = [];
        foreach ($input as $key=>$value) {
            $field = substr($key,1);
            if (array_key_exists($field,$before) && (string)$before[$field] !== (string)$value) $changed[] = $field;
        }
        emcore_pw_event($db,$after,$actor['USR_UID'],emcore_pw_user_role(),'record_updated','مشخصات فراخوان به‌روزرسانی شد.',$publicationRequest,emcore_pw_snapshot($before),['changed_fields'=>$changed,'submission_hash'=>$submissionHash]);
    }
    $db->commit();
    emcore_json(['success' => true, 'id' => $id, 'data' => $after]);
} catch (Throwable $exception) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    throw $exception;
}
