<?php

require_once __DIR__ . '/_module_permissions.php';

const EMCORE_ROYALTIES_MODULE = 'royalties';

function emcore_royalties_mine($db, $mineId)
{
    $stmt = $db->prepare(
        'SELECT id, mine_name, alias_name, cadastre_code
         FROM emcore_mines
         WHERE id = :id AND deleted_at IS NULL'
    );
    $stmt->execute([':id' => $mineId]);
    $mine = $stmt->fetch();
    if (!$mine) {
        throw new EmcoreHttpException(404, 'معدن فعال یافت نشد');
    }
    return $mine;
}

$action = emcore_action(['lookups', 'get_mine']);
emcore_require_permission(EMCORE_ROYALTIES_MODULE, 'read');
$db = emcore_db();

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

emcore_json([
    'success' => true,
    'data' => emcore_royalties_mine($db, emcore_positive_id('mine_id')),
]);
