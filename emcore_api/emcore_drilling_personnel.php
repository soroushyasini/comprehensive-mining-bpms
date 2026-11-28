<?php

require_once __DIR__ . '/_module_permissions.php';

const EMCORE_DRILLING_PERSONNEL = 'drilling_personnel';

function emcore_drilling_personnel_name_key($firstName, $lastName)
{
    $name = strtr($firstName . ' ' . $lastName, ['ي' => 'ی', 'ى' => 'ی', 'ك' => 'ک']);
    return preg_replace('/[\s\x{200C}\x{200D}-]+/u', '', $name);
}

function emcore_drilling_personnel_member($db, $id)
{
    $stmt = $db->prepare(
        'SELECT person_id, created_at, updated_at, removed_at
         FROM emcore_drilling_personnel WHERE person_id = :id FOR UPDATE'
    );
    $stmt->execute(['id' => $id]);
    return $stmt->fetch() ?: null;
}

$action = emcore_action(['list', 'create', 'add_existing', 'restore', 'remove']);
$capability = ['list' => 'read', 'create' => 'create', 'add_existing' => 'create', 'restore' => 'create', 'remove' => 'delete'][$action];
emcore_require_permission(EMCORE_DRILLING_PERSONNEL, 'read');
if ($capability !== 'read') {
    emcore_require_permission(EMCORE_DRILLING_PERSONNEL, $capability);
    emcore_require_csrf();
}
$db = emcore_db();

if ($action === 'list') {
    $rows = $db->query(
        'SELECT p.id AS person_id, p.first_name, p.last_name, r.removed_at,
                CASE WHEN p.deleted_at IS NULL AND p.is_active = 1 THEN 1 ELSE 0 END AS person_available
         FROM emcore_drilling_personnel r
         JOIN emcore_persons p ON p.id = r.person_id
         ORDER BY r.removed_at IS NOT NULL, p.last_name, p.first_name, p.id'
    )->fetchAll();
    emcore_json([
        'success' => true,
        'data' => $rows,
        'csrf_token' => emcore_csrf_token(),
        'permissions' => emcore_module_permissions(EMCORE_DRILLING_PERSONNEL),
    ]);
}

$hasName = $action === 'create' || $action === 'add_existing';
$firstName = $hasName ? emcore_string('first_name', true, 100) : null;
$lastName = $hasName ? emcore_string('last_name', true, 100) : null;
$nameKey = null;
if ($hasName) {
    if (!emcore_drilling_personnel_name_key($firstName, '') || !emcore_drilling_personnel_name_key('', $lastName)) {
        throw new EmcoreHttpException(422, 'نام و نام خانوادگی معتبر وارد کنید.');
    }
    $nameKey = emcore_drilling_personnel_name_key($firstName, $lastName);
}
$personId = null;
if (!$hasName || ($action === 'add_existing' && isset($_POST['person_id']) && $_POST['person_id'] !== '')) {
    $personId = emcore_positive_id('person_id');
}
if ($action === 'create') {
    $db->exec('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
}

$db->beginTransaction();
try {
    $person = null;
    if ($personId !== null) {
        $stmt = $db->prepare('SELECT id, first_name, last_name, is_active, deleted_at FROM emcore_persons WHERE id = :id FOR UPDATE');
        $stmt->execute(['id' => $personId]);
        $person = $stmt->fetch();
        if ($person && $hasName && emcore_drilling_personnel_name_key($person['first_name'], $person['last_name']) !== $nameKey) {
            $person = null;
        }
    } else {
        $stmt = $db->prepare(
            "SELECT id, first_name, last_name, is_active, deleted_at
             FROM emcore_persons
             WHERE CAST(REGEXP_REPLACE(
                 REPLACE(REPLACE(REPLACE(CONVERT(CONCAT(first_name, ' ', last_name) USING utf8mb4), 'ي', 'ی'), 'ى', 'ی'), 'ك', 'ک'),
                 CONCAT('[[:space:]', CONVERT(0xE2808CE2808D USING utf8mb4), '-]+'), ''
             ) AS BINARY) = CAST(:name_key AS BINARY)
             ORDER BY id LIMIT 2 FOR UPDATE"
        );
        $stmt->execute(['name_key' => $nameKey]);
        $matches = $stmt->fetchAll();
        if ($action === 'create' && $matches) {
            throw new EmcoreHttpException(409, 'این نام در سامانه وجود دارد. برای افزودن به فهرست، گزینه «شخص موجود» را انتخاب کنید.');
        }
        if (count($matches) > 1) {
            throw new EmcoreHttpException(409, 'چند نفر با این نام ثبت شده‌اند. شناسه شخص موردنظر را هم وارد کنید.');
        }
        $person = $matches[0] ?? null;
    }

    if ($action === 'create') {
        $db->prepare(
            'INSERT INTO emcore_persons (first_name, last_name, is_active, created_at, updated_at)
             VALUES (:first_name, :last_name, 1, NOW(), NOW())'
        )->execute(['first_name' => $firstName, 'last_name' => $lastName]);
        $personId = (int)$db->lastInsertId();
        $created = $db->prepare('SELECT * FROM emcore_persons WHERE id = :id');
        $created->execute(['id' => $personId]);
        emcore_audit('persons', 'create', 'person', $personId, null, $created->fetch(), ['source' => EMCORE_DRILLING_PERSONNEL]);
    } else {
        if ($hasName && (!$person || $person['deleted_at'] !== null || (int)$person['is_active'] !== 1)) {
            throw new EmcoreHttpException(404, 'شخص فعال با اطلاعات واردشده پیدا نشد.');
        }
        if ($person) $personId = (int)$person['id'];
    }

    $before = emcore_drilling_personnel_member($db, $personId);
    if (!$before && in_array($action, ['remove', 'restore'], true)) {
        throw new EmcoreHttpException(404, 'این شخص در فهرست حفاری ثبت نشده است.');
    }
    if ($action === 'restore' && ($person['deleted_at'] !== null || (int)$person['is_active'] !== 1)) {
        throw new EmcoreHttpException(409, 'پرونده این شخص غیرفعال است.');
    }

    $auditAction = null;
    if (!$before) {
        $db->prepare('INSERT INTO emcore_drilling_personnel (person_id) VALUES (:id)')->execute(['id' => $personId]);
        $auditAction = 'create';
    } elseif ($action === 'remove' && $before['removed_at'] === null) {
        $db->prepare('UPDATE emcore_drilling_personnel SET removed_at = NOW(), updated_at = NOW() WHERE person_id = :id')
            ->execute(['id' => $personId]);
        $auditAction = 'delete';
    } elseif ($action !== 'remove' && $before['removed_at'] !== null) {
        $db->prepare('UPDATE emcore_drilling_personnel SET removed_at = NULL, updated_at = NOW() WHERE person_id = :id')
            ->execute(['id' => $personId]);
        $auditAction = 'update';
    }
    if ($auditAction !== null) {
        emcore_audit(EMCORE_DRILLING_PERSONNEL, $auditAction, 'drilling_personnel', $personId, $before,
            emcore_drilling_personnel_member($db, $personId));
    }

    $db->commit();
} catch (Throwable $exception) {
    if ($db->inTransaction()) $db->rollBack();
    throw $exception;
}

emcore_json(['success' => true, 'person_id' => $personId], $action === 'create' ? 201 : 200);
