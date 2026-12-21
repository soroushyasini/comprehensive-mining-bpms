<?php

require_once __DIR__ . '/_correspondence.php';

function emcore_royalty_payments_require_schema($db)
{
    $ready = $db->query("SELECT 1 FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'emcore_royalty_payment_letters'")->fetchColumn();
    if (!$ready) {
        throw new EmcoreHttpException(503, 'به‌روزرسانی پایگاه دادهٔ پرداخت حقوق دولتی کامل نشده است');
    }
}

function emcore_royalty_payment_row($db, $mineId, $id, $lock = false)
{
    $stmt = $db->prepare('SELECT * FROM emcore_royalty_payment_letters
        WHERE mine_id = ? AND id = ?' . ($lock ? ' FOR UPDATE' : ''));
    $stmt->execute([$mineId, $id]);
    $row = $stmt->fetch();
    if (!$row) {
        throw new EmcoreHttpException(404, 'مکاتبهٔ پرداخت در این پرونده یافت نشد');
    }
    return $row;
}

function emcore_royalty_payment_public($row, $actor, &$connected)
{
    $letter = null;
    if ($connected) {
        try {
            $letter = emcore_correspondence_resolve($actor, (string)$row['letter_id'], true);
        } catch (EmcoreHttpException $error) {
            if ($error->status !== 503) {
                throw $error;
            }
            $connected = false;
        }
    }
    if ($letter !== null) {
        $letter['id'] = (string)$row['letter_id'];
    }
    return [
        'id' => (string)$row['id'],
        'description' => $row['description'],
        'lock_version' => (int)$row['lock_version'],
        'letter' => $letter,
        'letter_status' => $letter !== null ? 'available' : ($connected ? 'restricted' : 'unavailable'),
    ];
}

function emcore_royalty_payment_list($db, $mineId, $actor)
{
    $stmt = $db->prepare('SELECT * FROM emcore_royalty_payment_letters
        WHERE mine_id = ? ORDER BY id DESC');
    $stmt->execute([$mineId]);
    $connected = emcore_correspondence_enabled();
    $items = [];
    foreach ($stmt->fetchAll() as $row) {
        $items[] = emcore_royalty_payment_public($row, $actor, $connected);
    }
    return ['items' => $items, 'correspondence_available' => $connected];
}

function emcore_royalty_payment_require_connection()
{
    if (!emcore_correspondence_enabled()) {
        throw new EmcoreHttpException(503, 'اتصال به سامانهٔ مکاتبات در دسترس نیست');
    }
}

function emcore_royalty_payment_assert_unique($db, $mineId, $letterId, $id = null)
{
    $stmt = $db->prepare('SELECT id FROM emcore_royalty_payment_letters
        WHERE mine_id = ? AND letter_id = ?');
    $stmt->execute([$mineId, $letterId]);
    $existing = $stmt->fetchColumn();
    if ($existing !== false && (string)$existing !== (string)$id) {
        throw new EmcoreHttpException(409, 'این نامه قبلاً در مکاتبات پرداخت همین معدن ثبت شده است');
    }
}

function emcore_royalty_payment_write($db, $mineId, $actor, $action)
{
    $create = $action === 'payment_create';
    $delete = $action === 'payment_delete';
    $id = $create ? null : emcore_positive_id('id');
    $version = $create ? null : emcore_positive_id('lock_version');
    $description = $delete ? null : emcore_mh_text($_POST['description'] ?? null, 5000, true);
    $db->beginTransaction();
    try {
        // Same lock order as mine deletion. Prevent duplicate writes and orphaned links.
        emcore_royalties_mine($db, $mineId, true);
        $before = $create ? null : emcore_royalty_payment_row($db, $mineId, $id, true);
        if ($before && (int)$before['lock_version'] !== $version) {
            throw new EmcoreHttpException(409, 'این مکاتبه تغییر کرده است. فهرست را دوباره دریافت کنید');
        }
        if ($delete) {
            // Removing an existing local link is permitted even if its letter is no
            // longer visible, but a provider outage must not be mistaken for that.
            emcore_royalty_payment_require_connection();
            emcore_correspondence_resolve($actor, (string)$before['letter_id'], true);
            $db->prepare('DELETE FROM emcore_royalty_payment_letters WHERE id = ?')->execute([$id]);
            emcore_audit(EMCORE_ROYALTIES_MODULE, 'delete', 'royalty_payment_letter', $id, $before, null);
            $db->commit();
            return ['id' => (string)$id];
        }
        $letterId = $create || array_key_exists('letter_id', $_POST)
            ? emcore_correspondence_id($_POST['letter_id'] ?? null)
            : (string)$before['letter_id'];
        if ($create || $letterId !== (string)$before['letter_id']) {
            emcore_royalty_payment_require_connection();
            emcore_correspondence_resolve($actor, $letterId);
            emcore_royalty_payment_assert_unique($db, $mineId, $letterId, $id);
        }
        if ($create) {
            $stmt = $db->prepare('INSERT INTO emcore_royalty_payment_letters
                (mine_id, letter_id, description, created_by_usr_uid) VALUES (?, ?, ?, ?)');
            $stmt->execute([$mineId, $letterId, $description, $actor]);
            $id = $db->lastInsertId();
        } else {
            $stmt = $db->prepare('UPDATE emcore_royalty_payment_letters SET
                letter_id = ?, description = ?, updated_by_usr_uid = ?, lock_version = lock_version + 1
                WHERE id = ?');
            $stmt->execute([$letterId, $description, $actor, $id]);
        }
        $after = emcore_royalty_payment_row($db, $mineId, $id);
        emcore_audit(EMCORE_ROYALTIES_MODULE, $create ? 'create' : 'update',
            'royalty_payment_letter', $id, $before, $after);
        $db->commit();
        return ['id' => (string)$id, 'lock_version' => (int)$after['lock_version']];
    } catch (Throwable $error) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $error;
    }
}
