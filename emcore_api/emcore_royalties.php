<?php

require_once __DIR__ . '/_module_permissions.php';
require_once __DIR__ . '/_royalty_payments.php';
require_once __DIR__ . '/_royalty_assessments.php';
require_once __DIR__ . '/_royalty_cadastre.php';

const EMCORE_ROYALTIES_MODULE = 'royalties';

function emcore_royalties_mine($db, $mineId, $lock = false)
{
    $stmt = $db->prepare(
        'SELECT id, mine_name, alias_name, cadastre_code
         FROM emcore_mines
         WHERE id = :id AND deleted_at IS NULL' . ($lock ? ' FOR UPDATE' : '')
    );
    $stmt->execute([':id' => $mineId]);
    $mine = $stmt->fetch();
    if (!$mine) {
        throw new EmcoreHttpException(404, 'معدن فعال یافت نشد');
    }
    return $mine;
}

$letterActions = [
    'letter_registries' => 'emcore_correspondence_registries',
    'letter_organizations' => 'emcore_correspondence_organizations',
    'letter_browse' => 'emcore_correspondence_browse',
];
$writeActions = [
    'payment_create' => 'create', 'payment_update' => 'update', 'payment_delete' => 'delete',
    'assessment_create' => 'create', 'assessment_update' => 'update', 'assessment_delete' => 'delete',
    'cadastre_create' => 'create', 'cadastre_update' => 'update', 'cadastre_delete' => 'delete',
];
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && !$_POST && !$_FILES && !empty($_SERVER['CONTENT_LENGTH'])
    && stripos($_SERVER['CONTENT_TYPE'] ?? '', 'multipart/form-data') === 0) {
    throw new EmcoreHttpException(413, 'حجم تصویر بیش از حد مجاز بارگذاری سرور است');
}
$action = emcore_action(array_merge(['lookups', 'get_mine', 'payment_list', 'assessment_list',
    'cadastre_list', 'cadastre_image', 'cadastre_download'],
    array_keys($letterActions), array_keys($writeActions)));
$actor = emcore_require_permission(EMCORE_ROYALTIES_MODULE, 'read')['USR_UID'];
$db = emcore_db();
if (!$db->query("SELECT 1 FROM emcore_modules WHERE module_key='royalties' AND is_active=1")->fetchColumn()) {
    throw new EmcoreHttpException(403, 'ماژول حقوق دولتی غیرفعال است');
}
if (isset($writeActions[$action])) {
    emcore_require_permission(EMCORE_ROYALTIES_MODULE, $writeActions[$action]);
    emcore_require_csrf();
}

if ($action === 'lookups') {
    $mines = $db->query(
        'SELECT id, mine_name, alias_name, cadastre_code
         FROM emcore_mines WHERE deleted_at IS NULL
         ORDER BY mine_name, id'
    )->fetchAll();
    emcore_json([
        'success' => true,
        'data' => ['mines' => $mines],
        'permissions' => emcore_module_permissions(EMCORE_ROYALTIES_MODULE),
        'csrf_token' => emcore_csrf_token(),
        'today' => emcore_mh_today(),
    ]);
}

$mineId = emcore_positive_id('mine_id');
$mine = emcore_royalties_mine($db, $mineId);
if ($action === 'get_mine') {
    emcore_json(['success' => true, 'data' => $mine]);
}
if (isset($letterActions[$action])) {
    $scope = $_POST['letter_scope'] ?? 'payment';
    if ($scope === 'assessment' && !isset($_POST['id'])) {
        emcore_royalty_assessments_require_schema($db);
        if (isset($_POST['assessment_id'])) {
            emcore_royalty_assessment_row($db, $mineId, emcore_positive_id('assessment_id'));
        }
    } elseif ($scope === 'payment' && !isset($_POST['assessment_id'])) {
        emcore_royalty_payments_require_schema($db);
        if (isset($_POST['id'])) {
            emcore_royalty_payment_row($db, $mineId, emcore_positive_id('id'));
        }
    } else {
        throw new EmcoreHttpException(422, 'نوع پروندهٔ مکاتبات نامعتبر است');
    }
    emcore_royalty_require_connection();
    emcore_json(['success' => true, 'data' => $letterActions[$action]($actor, $_POST)]);
}
if (strpos($action, 'assessment_') === 0) {
    emcore_royalty_assessments_require_schema($db);
    if ($action === 'assessment_list') {
        emcore_json(['success' => true, 'data' => emcore_royalty_assessment_list($db, $mineId, $actor)]);
    }
    $data = emcore_royalty_assessment_write($db, $mineId, $actor, $action);
    emcore_json(['success' => true, 'data' => $data], $action === 'assessment_create' ? 201 : 200);
}
if (strpos($action, 'cadastre_') === 0) {
    emcore_royalty_cadastre_require_schema($db);
    if ($action === 'cadastre_list') {
        emcore_json(['success' => true, 'data' => emcore_royalty_cadastre_list($db, $mineId)]);
    }
    if ($action === 'cadastre_image' || $action === 'cadastre_download') {
        emcore_royalty_cadastre_send_image($db, $mineId, emcore_positive_id('id'), $action === 'cadastre_download');
    }
    $data = emcore_royalty_cadastre_write($db, $mineId, $actor, $action);
    emcore_json(['success' => true, 'data' => $data], $action === 'cadastre_create' ? 201 : 200);
}
emcore_royalty_payments_require_schema($db);
if ($action === 'payment_list') {
    emcore_json(['success' => true, 'data' => emcore_royalty_payment_list($db, $mineId, $actor)]);
}
$data = emcore_royalty_payment_write($db, $mineId, $actor, $action);
emcore_json(['success' => true, 'data' => $data], $action === 'payment_create' ? 201 : 200);
