<?php

require_once __DIR__ . '/_royalty_assessments.php';
require_once __DIR__ . '/_mine_history_storage.php';

function emcore_royalty_cadastre_require_schema($db)
{
    $ready = $db->query("SELECT 1 FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'emcore_royalty_cadastre_snapshots'")->fetchColumn();
    if (!$ready) {
        throw new EmcoreHttpException(503, 'به‌روزرسانی پایگاه دادهٔ اعلام‌های کاداستر کامل نشده است');
    }
}

function emcore_royalty_cadastre_row($db, $mineId, $id, $lock = false)
{
    $stmt = $db->prepare('SELECT * FROM emcore_royalty_cadastre_snapshots
        WHERE mine_id = ? AND id = ?' . ($lock ? ' FOR UPDATE' : ''));
    $stmt->execute([$mineId, $id]);
    $row = $stmt->fetch();
    if (!$row) {
        throw new EmcoreHttpException(404, 'اعلام کاداستر در این پرونده یافت نشد');
    }
    return $row;
}

function emcore_royalty_cadastre_amount_fields()
{
    return ['notified_royalty_amount', 'extraction_damage', 'discount_amount', 'current_year_royalty',
        'prior_years_debt', 'late_penalties', 'confirmed_payments', 'payable_balance'];
}

function emcore_royalty_cadastre_input($input)
{
    $year = emcore_mh_digits(emcore_mh_text($input['observation_year'] ?? null, 4, true));
    $month = emcore_mh_digits(emcore_mh_text($input['observation_month'] ?? null, 2, true));
    if (!preg_match('/^1[34][0-9]{2}$/D', $year) || !preg_match('/^(0?[1-9]|1[0-2])$/D', $month)) {
        throw new EmcoreHttpException(422, 'سال یا ماه مشاهدهٔ کاداستر نامعتبر است');
    }
    $notice = emcore_mh_text($input['notice_number'] ?? null, 100);
    $fields = [
        'observation_year' => (int)$year,
        'observation_month' => (int)$month,
        'notice_number' => $notice === '' ? null : $notice,
        'notice_date_fa' => emcore_royalty_assessment_date($input['notice_date_fa'] ?? null),
    ];
    foreach (emcore_royalty_cadastre_amount_fields() as $field) {
        $fields[$field] = emcore_royalty_money($input[$field] ?? null, $field, $field === 'payable_balance', true);
    }
    return $fields;
}

function emcore_royalty_cadastre_storage_ready()
{
    try {
        emcore_mh_storage_root();
        return class_exists('finfo');
    } catch (RuntimeException $error) {
        return false;
    }
}

function emcore_royalty_cadastre_upload($required)
{
    $input = $_FILES['file'] ?? null;
    if (!$input || ($input['error'] ?? null) === UPLOAD_ERR_NO_FILE) {
        if ($required || ($_POST['replace_image'] ?? '') === '1') {
            throw new EmcoreHttpException(422, 'تصویر کاداستر الزامی است');
        }
        return null;
    }
    if (!emcore_royalty_cadastre_storage_ready()) {
        throw new EmcoreHttpException(503, 'مخزن خصوصی تصاویر کاداستر در دسترس نیست');
    }
    $image = emcore_mh_validate_upload('cadastre_image');
    $dims = @getimagesize($image['temporary_path']);
    if (!$dims || $dims['mime'] !== $image['mime_type'] || $dims[0] < 1 || $dims[1] < 1
        || $dims[0] * $dims[1] > 40000000) {
        throw new EmcoreHttpException(422, 'محتوا یا ابعاد تصویر کاداستر معتبر نیست');
    }
    $tail = file_get_contents($image['temporary_path'], false, null, max(0, $image['file_size'] - 1024));
    if ($tail === false || ($image['mime_type'] === 'image/png'
        ? substr($tail, -12) !== "\x00\x00\x00\x00IEND\xae\x42\x60\x82"
        : strpos($tail, "\xff\xd9") === false)) {
        throw new EmcoreHttpException(422, 'فایل تصویر ناقص است');
    }
    return $image;
}

function emcore_royalty_cadastre_list($db, $mineId)
{
    $stmt = $db->prepare('SELECT id, observation_year, observation_month, notice_number, notice_date_fa,
        notified_royalty_amount, extraction_damage, discount_amount, current_year_royalty, prior_years_debt,
        late_penalties, confirmed_payments, payable_balance, original_filename, mime_type, file_size, lock_version
        FROM emcore_royalty_cadastre_snapshots WHERE mine_id = ?
        ORDER BY observation_year DESC, observation_month DESC');
    $stmt->execute([$mineId]);
    $items = $stmt->fetchAll();
    foreach ($items as &$row) {
        $row['id'] = (string)$row['id'];
        $row['lock_version'] = (int)$row['lock_version'];
        $row['file_size'] = (int)$row['file_size'];
        foreach (emcore_royalty_cadastre_amount_fields() as $field) {
            $row[$field] = emcore_royalty_public_money($row[$field]);
        }
    }
    unset($row);
    return ['items' => $items, 'storage_ready' => emcore_royalty_cadastre_storage_ready(),
        'max_upload_bytes' => emcore_mh_storage_settings()['max_bytes']];
}

function emcore_royalty_cadastre_assert_month($db, $mineId, $fields, $id)
{
    $stmt = $db->prepare('SELECT id FROM emcore_royalty_cadastre_snapshots
        WHERE mine_id = ? AND observation_year = ? AND observation_month = ?');
    $stmt->execute([$mineId, $fields['observation_year'], $fields['observation_month']]);
    $other = $stmt->fetchColumn();
    if ($other !== false && (string)$other !== (string)$id) {
        throw new EmcoreHttpException(409, 'اعلام کاداستر این ماه قبلاً ثبت شده است. ردیف همان ماه را ویرایش کنید',
            ['existing_id' => (string)$other]);
    }
}

function emcore_royalty_cadastre_write($db, $mineId, $actor, $action)
{
    $create = $action === 'cadastre_create';
    $delete = $action === 'cadastre_delete';
    $id = $create ? null : emcore_positive_id('id');
    $version = $create ? null : emcore_positive_id('lock_version');
    if (!$delete) emcore_royalty_require_money_schema($db, 'emcore_royalty_cadastre_snapshots', emcore_royalty_cadastre_amount_fields());
    $fields = $delete ? [] : emcore_royalty_cadastre_input($_POST);
    $image = $delete ? null : emcore_royalty_cadastre_upload($create);
    $stored = null;
    $db->beginTransaction();
    try {
        emcore_royalties_mine($db, $mineId, true);
        $before = $create ? null : emcore_royalty_cadastre_row($db, $mineId, $id, true);
        if ($before && (int)$before['lock_version'] !== $version) {
            throw new EmcoreHttpException(409, 'این اعلام کاداستر تغییر کرده است. فهرست را دوباره دریافت کنید');
        }
        if ($delete) {
            $db->prepare('DELETE FROM emcore_royalty_cadastre_snapshots WHERE id = ?')->execute([$id]);
            emcore_audit(EMCORE_ROYALTIES_MODULE, 'delete', 'royalty_cadastre_snapshot', $id, $before, null);
            $db->commit();
            return ['id' => (string)$id];
        }
        emcore_royalty_cadastre_assert_month($db, $mineId, $fields, $id);
        // A new immutable private file is staged before the row changes.
        // The previous image is retained with the audit entry, including on replacement.
        if ($image) {
            try {
                $stored = emcore_mh_store_upload($image, $mineId, 'royalty_cadastre');
            } catch (RuntimeException $error) {
                throw new EmcoreHttpException(503, 'ذخیرهٔ تصویر کاداستر انجام نشد. دوباره تلاش کنید');
            }
        }
        foreach (['original_filename', 'storage_path', 'mime_type', 'file_size', 'sha256'] as $field) {
            $fields[$field] = ($stored ?? $before)[$field];
        }
        if ($create) {
            $stmt = $db->prepare('INSERT INTO emcore_royalty_cadastre_snapshots
                (mine_id, observation_year, observation_month, notice_number, notice_date_fa, notified_royalty_amount,
                 extraction_damage, discount_amount, current_year_royalty, prior_years_debt, late_penalties,
                 confirmed_payments, payable_balance, original_filename, storage_path, mime_type, file_size, sha256,
                 created_by_usr_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
            $stmt->execute(array_merge([$mineId], array_values($fields), [$actor]));
            $id = $db->lastInsertId();
        } else {
            $stmt = $db->prepare('UPDATE emcore_royalty_cadastre_snapshots SET observation_year = ?, observation_month = ?,
                notice_number = ?, notice_date_fa = ?, notified_royalty_amount = ?, extraction_damage = ?, discount_amount = ?,
                current_year_royalty = ?, prior_years_debt = ?, late_penalties = ?, confirmed_payments = ?, payable_balance = ?,
                original_filename = ?, storage_path = ?, mime_type = ?, file_size = ?, sha256 = ?,
                updated_by_usr_uid = ?, lock_version = lock_version + 1 WHERE id = ?');
            $stmt->execute(array_merge(array_values($fields), [$actor, $id]));
        }
        $after = emcore_royalty_cadastre_row($db, $mineId, $id);
        emcore_audit(EMCORE_ROYALTIES_MODULE, $create ? 'create' : 'update',
            'royalty_cadastre_snapshot', $id, $before, $after);
        $db->commit();
        return ['id' => (string)$id, 'lock_version' => (int)$after['lock_version']];
    } catch (Throwable $error) {
        if ($db->inTransaction()) {
            $db->rollBack();
            emcore_mh_remove_failed_upload($stored);
        }
        throw $error;
    }
}

function emcore_royalty_cadastre_send_image($db, $mineId, $id, $download)
{
    $row = emcore_royalty_cadastre_row($db, $mineId, $id);
    if (isset($_POST['lock_version']) && emcore_positive_id('lock_version') !== (int)$row['lock_version']) {
        throw new EmcoreHttpException(409, 'این اعلام کاداستر تغییر کرده است. فهرست را دوباره دریافت کنید');
    }
    if (!in_array($row['mime_type'], ['image/jpeg', 'image/png'], true)) {
        throw new EmcoreHttpException(404, 'تصویر معتبر یافت نشد');
    }
    if (!emcore_royalty_cadastre_storage_ready()) {
        throw new EmcoreHttpException(503, 'مخزن خصوصی تصاویر کاداستر در دسترس نیست');
    }
    if (strpos($row['storage_path'], 'royalty_cadastre/' . $mineId . '/') !== 0) {
        throw new EmcoreHttpException(404, 'تصویر کاداستر در این پرونده یافت نشد');
    }
    $path = emcore_mh_file_path($row['storage_path'], 'royalty_cadastre');
    $ownerDirectory = rtrim(emcore_mh_storage_root(), '/\\') . DIRECTORY_SEPARATOR . 'royalty_cadastre'
        . DIRECTORY_SEPARATOR . $mineId . DIRECTORY_SEPARATOR;
    $insideOwner = DIRECTORY_SEPARATOR === '\\' ? stripos($path, $ownerDirectory) === 0 : strpos($path, $ownerDirectory) === 0;
    if (!$insideOwner
        || filesize($path) !== (int)$row['file_size']
        || !hash_equals($row['sha256'], (string)hash_file('sha256', $path))) {
        throw new EmcoreHttpException(404, 'تصویر کاداستر در مخزن یافت نشد یا قابل خواندن نیست');
    }
    $stream = fopen($path, 'rb');
    if ($stream === false) throw new EmcoreHttpException(404, 'تصویر کاداستر قابل خواندن نیست');
    session_write_close();
    header('Content-Type: ' . $row['mime_type']);
    header('Content-Length: ' . $row['file_size']);
    header('Content-Disposition: ' . ($download ? 'attachment' : 'inline') . '; filename="cadastre-image.' .
        ($row['mime_type'] === 'image/png' ? 'png' : 'jpg') . '"; filename*=UTF-8\'\'' . rawurlencode($row['original_filename']));
    fpassthru($stream);
    fclose($stream);
    exit;
}
