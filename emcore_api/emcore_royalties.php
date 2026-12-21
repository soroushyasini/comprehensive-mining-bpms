<?php

require_once __DIR__ . '/_module_permissions.php';
require_once __DIR__ . '/_royalty_payments.php';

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
$writeActions = ['payment_create' => 'create', 'payment_update' => 'update', 'payment_delete' => 'delete'];
$action = emcore_action(array_merge(['lookups', 'get_mine', 'payment_list'],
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
    ]);
}

$mineId = emcore_positive_id('mine_id');
$mine = emcore_royalties_mine($db, $mineId);
if ($action === 'get_mine') {
    emcore_json(['success' => true, 'data' => $mine]);
}
emcore_royalty_payments_require_schema($db);
if (isset($letterActions[$action])) {
    if (isset($_POST['id'])) {
        emcore_royalty_payment_row($db, $mineId, emcore_positive_id('id'));
    }
    emcore_royalty_payment_require_connection();
    emcore_json(['success' => true, 'data' => $letterActions[$action]($actor, $_POST)]);
}
if ($action === 'payment_list') {
    emcore_json(['success' => true, 'data' => emcore_royalty_payment_list($db, $mineId, $actor)]);
}
$data = emcore_royalty_payment_write($db, $mineId, $actor, $action);
emcore_json(['success' => true, 'data' => $data], $action === 'payment_create' ? 201 : 200);
