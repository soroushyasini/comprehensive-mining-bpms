<?php

require_once __DIR__ . '/_correspondence.php';

function emcore_mh_letters_schema_ready()
{
    static $ready;
    if ($ready === null) {
        $ready = (bool)emcore_mh_one(
            "SELECT 1 FROM information_schema.TABLES
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'emcore_mine_history_letters'"
        );
    }
    return $ready;
}

function emcore_mh_letters_require_ready()
{
    if (!emcore_correspondence_enabled()) {
        throw new EmcoreHttpException(503, 'اتصال به سامانهٔ مکاتبات فعال نیست');
    }
    if (!emcore_mh_letters_schema_ready()) {
        throw new EmcoreHttpException(503, 'به‌روزرسانی پایگاه دادهٔ مکاتبات سوابق کامل نیست');
    }
}

function emcore_mh_letter_changes($raw, $action)
{
    $changes = ['add' => [], 'remove' => []];
    if ($raw === null) {
        return $changes;
    }
    $value = is_string($raw) ? json_decode($raw, false, 8, JSON_BIGINT_AS_STRING) : null;
    if (!is_object($value) || array_diff(array_keys(get_object_vars($value)), ['add', 'remove'])
        || (property_exists($value, 'add') && !is_array($value->add))
        || (property_exists($value, 'remove') && !is_array($value->remove))) {
        throw new EmcoreHttpException(422, 'تغییرات مکاتبات نامعتبر است');
    }
    foreach ($value->add ?? [] as $id) {
        $changes['add'][] = emcore_correspondence_id($id);
    }
    $changes['add'] = array_values(array_unique($changes['add']));
    sort($changes['add'], SORT_STRING);
    foreach ($value->remove ?? [] as $removal) {
        if ($action === 'create' || !is_object($removal)) {
            throw new EmcoreHttpException(422, 'برداشتن پیوند در این درخواست مجاز نیست');
        }
        $id = emcore_correspondence_id($removal->id ?? null);
        $changes['remove'][$id] = emcore_mh_text($removal->reason ?? null, 500, true);
    }
    return $changes;
}

function emcore_mh_apply_letters($historyId, $actor, $changes)
{
    if (!$changes['add'] && !$changes['remove']) {
        return;
    }
    emcore_mh_letters_require_ready();
    $db = emcore_db();
    $removals = [];
    foreach ($changes['remove'] as $id => $reason) {
        $link = emcore_mh_one(
            'SELECT * FROM emcore_mine_history_letters WHERE id = ? AND history_id = ? AND removed_at IS NULL',
            [(string)$id, $historyId]
        );
        if (!$link) {
            throw new EmcoreHttpException(404, 'پیوند نامه یافت نشد');
        }
        $letter = (string)$link['automation_letter_id'];
        if (in_array($letter, $changes['add'], true)) {
            throw new EmcoreHttpException(422, 'یک نامه را نمی‌توان هم‌زمان افزود و برداشت');
        }
        emcore_correspondence_resolve($actor, $letter);
        $removals[] = [$link, $reason];
    }

    foreach ($changes['add'] as $letter) {
        emcore_correspondence_resolve($actor, $letter);
        $before = emcore_mh_one(
            'SELECT * FROM emcore_mine_history_letters WHERE history_id = ? AND automation_letter_id = ?',
            [$historyId, $letter]
        );
        if ($before && $before['removed_at'] === null) {
            continue;
        }
        if ($before) {
            $id = $before['id'];
            $db->prepare('UPDATE emcore_mine_history_letters SET created_by_usr_uid = ?, created_at = NOW(),
                         removed_by_usr_uid = NULL, removed_at = NULL WHERE id = ?')->execute([$actor, $id]);
        } else {
            $db->prepare('INSERT INTO emcore_mine_history_letters (history_id, automation_letter_id, created_by_usr_uid)
                         VALUES (?, ?, ?)')->execute([$historyId, $letter, $actor]);
            $id = $db->lastInsertId();
        }
        $after = emcore_mh_one('SELECT * FROM emcore_mine_history_letters WHERE id = ?', [$id]);
        emcore_audit('mines', $before ? 'update' : 'create', 'mine_history_letter', $id, $before ?: null, $after);
    }

    foreach ($removals as [$before, $reason]) {
        $id = $before['id'];
        $db->prepare('UPDATE emcore_mine_history_letters SET removed_by_usr_uid = ?, removed_at = NOW() WHERE id = ?')
            ->execute([$actor, $id]);
        $after = emcore_mh_one('SELECT * FROM emcore_mine_history_letters WHERE id = ?', [$id]);
        emcore_audit('mines', 'update', 'mine_history_letter', $id, $before, $after, ['reason' => $reason]);
    }
}

function emcore_mh_letters_for_records(array &$records, $actor)
{
    foreach ($records as &$record) {
        $record['letters'] = [];
    }
    unset($record);
    if (!emcore_correspondence_enabled()) {
        return 'disabled';
    }
    if (!emcore_mh_letters_schema_ready()) {
        return 'unavailable';
    }
    if (!$records) {
        return 'available';
    }

    $ids = array_column($records, 'id');
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $links = emcore_correspondence_rows(
        "SELECT id, history_id, automation_letter_id FROM emcore_mine_history_letters
         WHERE history_id IN ($placeholders) AND removed_at IS NULL ORDER BY id",
        $ids
    );
    $byHistory = [];
    try {
        foreach ($links as $link) {
            $letter = (string)$link['automation_letter_id'];
            $visible = emcore_correspondence_resolve($actor, $letter, true);
            if ($visible !== null) {
                $byHistory[$link['history_id']][] = ['id' => (string)$link['id'], 'letter_id' => $letter] + $visible;
            }
        }
    } catch (EmcoreHttpException $exception) {
        if ($exception->status !== 503) {
            throw $exception;
        }
        return 'unavailable';
    }
    foreach ($records as &$record) {
        $record['letters'] = $byHistory[$record['id']] ?? [];
    }
    return 'available';
}

function emcore_mh_record_response($record, $actor, $status = 200, $replayed = false)
{
    $records = [$record];
    $lettersStatus = emcore_mh_letters_for_records($records, $actor);
    $response = ['success' => true, 'data' => $records[0], 'letters_status' => $lettersStatus];
    if ($replayed) {
        $response['replayed'] = true;
    }
    emcore_json($response, $status);
}
