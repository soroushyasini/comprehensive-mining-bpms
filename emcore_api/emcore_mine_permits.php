<?php

require_once __DIR__ . '/_mine_history_storage.php';

$action = emcore_action(['list', 'upload', 'image']);
$user = emcore_require_permission('mines', 'read');
$mineId = emcore_positive_id('mine_id');
$db = emcore_db();

if ($action === 'list') {
    emcore_mh_mine($mineId);
    $list = $db->prepare(
        'SELECT id, permit_type, cadastre_code, license_number, original_filename
         FROM emcore_mine_permits WHERE mine_id = ? ORDER BY id DESC'
    );
    $list->execute([$mineId]);
    $storageReady = false;
    try {
        emcore_mh_storage_root();
        $storageReady = class_exists('finfo');
    } catch (RuntimeException $exception) {
        // The metadata remains available while private storage is offline.
    }
    emcore_json([
        'success' => true,
        'data' => $list->fetchAll(),
        'can_create' => (int)emcore_module_permissions('mines')['can_create'] === 1,
        'storage_ready' => $storageReady,
        'max_upload_bytes' => emcore_mh_storage_settings()['max_bytes'],
        'csrf_token' => emcore_csrf_token(),
    ]);
}

if ($action === 'image') {
    $id = emcore_positive_id('id');
    $image = emcore_mh_one(
        'SELECT p.original_filename, p.storage_path, p.mime_type
         FROM emcore_mine_permits p JOIN emcore_mines m ON m.id = p.mine_id
         WHERE p.id = ? AND p.mine_id = ? AND m.deleted_at IS NULL',
        [$id, $mineId]
    );
    if (!$image) {
        throw new EmcoreHttpException(404, 'تصویر مجوز یافت نشد');
    }
    $mime = $image['mime_type'];
    if (!in_array($mime, ['image/jpeg', 'image/png'], true)) {
        throw new RuntimeException('Unexpected mine permit image type.');
    }
    $path = emcore_mh_file_path($image['storage_path'], 'permits');
    $stream = fopen($path, 'rb');
    if ($stream === false) {
        throw new EmcoreHttpException(404, 'تصویر مجوز در مخزن یافت نشد');
    }
    session_write_close();
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($path));
    header("Content-Disposition: inline; filename*=UTF-8''" . rawurlencode($image['original_filename']));
    fpassthru($stream);
    fclose($stream);
    exit;
}

emcore_require_permission('mines', 'create');
emcore_require_csrf();
$type = emcore_mh_text($_POST['permit_type'] ?? null, 24, true);
if (!in_array($type, ['exploration_license', 'discovery_certificate', 'exploitation_license'], true)) {
    throw new EmcoreHttpException(422, 'نوع مجوز نامعتبر است');
}
$cadastre = emcore_mh_text($_POST['cadastre_code'] ?? null, 50, true);
$license = emcore_mh_text($_POST['license_number'] ?? null, 50, true);
$file = emcore_mh_validate_upload('permit_image');

$stored = null;
$db->beginTransaction();
try {
    // The parent lock also serializes mine deletion and repeated uploads.
    emcore_mh_mine($mineId, true);
    $existing = emcore_mh_one(
        'SELECT id FROM emcore_mine_permits
         WHERE mine_id = ? AND permit_type = ? AND cadastre_code = ? AND license_number = ? AND sha256 = ?',
        [$mineId, $type, $cadastre, $license, $file['sha256']]
    );
    if ($existing) {
        $db->commit();
        emcore_json(['success' => true, 'id' => (int)$existing['id'], 'replayed' => true]);
    }

    $stored = emcore_mh_store_upload($file, $mineId, 'permits');
    $db->prepare(
        'INSERT INTO emcore_mine_permits
         (mine_id, permit_type, cadastre_code, license_number, original_filename, storage_path, mime_type,
          file_size, sha256, uploaded_by_usr_uid)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )->execute([
        $mineId, $type, $cadastre, $license, $stored['original_filename'], $stored['storage_path'],
        $stored['mime_type'], $stored['file_size'], $stored['sha256'], $user['USR_UID'],
    ]);
    $id = (int)$db->lastInsertId();
    emcore_audit('mines', 'create', 'mine_permit', $id, null, emcore_mh_one('SELECT * FROM emcore_mine_permits WHERE id = ?', [$id]));
    $db->commit();
} catch (Throwable $exception) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    emcore_mh_remove_failed_upload($stored);
    throw $exception;
}
emcore_json(['success' => true, 'id' => $id], 201);
