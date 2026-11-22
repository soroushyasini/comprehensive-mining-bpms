<?php

function emcore_procurement_backup_allowed()
{
    static $allowed;
    if ($allowed !== null) return $allowed;
    $enabled = getenv('EMCORE_PROCUREMENT_BACKUP_ENABLED');
    if ($enabled === false) {
        $path = __DIR__ . '/emcore_config.php';
        $config = is_file($path) ? require $path : [];
        $enabled = $config['procurement_backup_enabled'] ?? false;
    }
    return $allowed = filter_var($enabled, FILTER_VALIDATE_BOOLEAN)
        && emcore_pw_enabled() && emcore_pw_user_role() === 'operator';
}

function emcore_procurement_backup_source($db)
{
    return hash('sha256', $db->query('SELECT DATABASE()')->fetchColumn() . ':' . emcore_current_user()['USR_UID']);
}

function emcore_procurement_backup_cursor($name, $fallback)
{
    if (!isset($_POST[$name])) return $fallback;
    $value = filter_input(INPUT_POST, $name, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);
    if ($value === false || $value === null) throw new EmcoreHttpException(422, 'موقعیت فهرست پشتیبان معتبر نیست.');
    return $value;
}

function emcore_procurement_backup_group($db, $sql, $ids, $extra = [])
{
    $query = $db->prepare(str_replace('{ids}', implode(',', array_fill(0, count($ids), '?')), $sql));
    $query->execute(array_merge($extra, $ids));
    $groups = [];
    foreach ($query as $row) {
        $id = $row['procurement_id'];
        unset($row['procurement_id']);
        $groups[$id][] = $row;
    }
    return $groups;
}

// Keep the shared event payload limited to fields rendered in the panel.
function emcore_procurement_backup_event_changes($json)
{
    $value = json_decode((string)$json, true);
    if (!is_array($value)) return [];
    return array_intersect_key($value, array_flip([
        'participation_status', 'follow_up_stage', 'pending_result', 'operator_managed', 'changed_fields',
    ]));
}

function emcore_procurement_backup_records($db, $rows, $actor)
{
    if (!$rows) return [];
    $ids = array_column($rows, 'id');
    $files = emcore_procurement_backup_group($db,
        "SELECT f.procurement_id, f.id, f.event_id, f.file_role, f.original_filename, f.extension,
                f.mime_type, f.file_size, f.sha256, f.legacy_reference, f.created_at,
                (f.record_origin = 'managed') AS is_downloadable,
                CONCAT_WS(' ',u.USR_FIRSTNAME,u.USR_LASTNAME) AS uploader_name
         FROM emcore_procurement_files f LEFT JOIN USERS u ON u.USR_UID = f.uploaded_by_usr_uid
         WHERE f.procurement_id IN ({ids}) AND f.deleted_at IS NULL ORDER BY f.id", $ids);
    $events = emcore_procurement_backup_group($db,
        "SELECT e.procurement_id, e.id, e.event_type, e.actor_role, e.body, e.corrects_event_id, e.created_at,
                e.before_data, e.after_data, CONCAT_WS(' ',u.USR_FIRSTNAME,u.USR_LASTNAME) AS author_name
         FROM emcore_procurement_events e LEFT JOIN USERS u ON u.USR_UID = e.actor_usr_uid
         WHERE e.procurement_id IN ({ids}) ORDER BY e.id DESC", $ids);
    $readers = emcore_procurement_backup_group($db,
        "SELECT e.procurement_id, r.event_id, r.first_seen_at, r.last_seen_at,
                CONCAT_WS(' ',u.USR_FIRSTNAME,u.USR_LASTNAME) AS user_name
         FROM emcore_procurement_event_reads r JOIN emcore_procurement_events e ON e.id = r.event_id
         LEFT JOIN USERS u ON u.USR_UID = r.usr_uid
         WHERE e.procurement_id IN ({ids}) ORDER BY r.event_id, r.first_seen_at, r.usr_uid", $ids);
    $notifications = emcore_procurement_backup_group($db,
        "SELECT e.procurement_id, n.id, n.event_id, n.created_at, n.read_at
         FROM emcore_procurement_notifications n JOIN emcore_procurement_events e ON e.id = n.event_id
         WHERE n.recipient_usr_uid = ? AND e.procurement_id IN ({ids}) ORDER BY n.id DESC", $ids, [$actor]);

    $records = [];
    foreach ($rows as $row) {
        $id = $row['id'];
        $row['legacy_native_link'] = !empty($row['app_uid']);
        unset($row['app_uid'], $row['last_del_index'], $row['owner_usr_uid'], $row['manager_usr_uid'],
            $row['created_by_usr_uid'], $row['updated_by_usr_uid'], $row['deleted_at'], $row['lock_version']);
        $recordEvents = $events[$id] ?? [];
        foreach ($recordEvents as &$event) {
            $event['before_data'] = emcore_procurement_backup_event_changes($event['before_data']);
            $event['after_data'] = emcore_procurement_backup_event_changes($event['after_data']);
        }
        unset($event);
        $record = [
            'notice' => $row, 'events' => $recordEvents, 'files' => $files[$id] ?? [],
            'readers' => $readers[$id] ?? [], 'notifications' => $notifications[$id] ?? [],
        ];
        $stable = $record;
        unset($stable['notice']['days_left'], $stable['notice']['deadline_state']);
        $record['revision'] = hash('sha256', json_encode($stable, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
        $records[] = $record;
    }
    return $records;
}

function emcore_procurement_backup_dispatch($db, $action)
{
    if (!emcore_procurement_backup_allowed()) throw new EmcoreHttpException(403, 'پشتیبان‌گیری محلی برای این حساب فعال نیست.');
    emcore_require_csrf();
    if (!hash_equals(emcore_procurement_backup_source($db), emcore_string('backup_source', true, 64))) {
        throw new EmcoreHttpException(403, 'حساب یا محیط سامانه تغییر کرده است. پنل را دوباره باز کنید.');
    }
    $actor = emcore_current_user()['USR_UID'];
    // Permission and CSRF checks are complete. Large transfers should not lock the work panel.
    session_write_close();

    if ($action === 'backup_file') {
        $id = emcore_positive_id('id');
        $file = emcore_procurement_file_row($db, emcore_positive_id('file_id'), false, true);
        if (!$file || (int)$file['procurement_id'] !== $id) throw new EmcoreHttpException(404, 'پیوست یافت نشد.');
        $sha = emcore_string('sha256', true, 64);
        if (!is_string($file['sha256']) || !hash_equals($file['sha256'], $sha)) {
            throw new EmcoreHttpException(409, 'پیوست تغییر کرده یا فایل آن در دسترس نیست.');
        }
        emcore_procurement_send_download($file, true);
    }

    $scope = emcore_pw_scope();
    $where = 'p.deleted_at IS NULL AND ' . $scope['sql'];
    $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $db->beginTransaction();
    try {
        $clock = $db->query('SELECT CURRENT_DATE AS today, NOW() AS captured_at')->fetch();
        $params = $scope['params'] + [':favorite_actor' => $actor];
        $select = 'SELECT ' . emcore_procurement_select_columns(true) . ' FROM emcore_procurement_notices p WHERE ' . $where;
        if ($action === 'backup_record') {
            $query = $db->prepare($select . ' AND p.id = :id');
            $query->execute($params + [':id' => emcore_positive_id('id')]);
            $record = emcore_procurement_backup_records($db, $query->fetchAll(), $actor)[0] ?? null;
            if (!$record) throw new EmcoreHttpException(404, 'فراخوان دیگر در فهرست قابل‌دسترسی نیست.');
            $data = $record + $clock;
        } else {
            $after = emcore_procurement_backup_cursor('after_id', 0);
            $upper = emcore_procurement_backup_cursor('upper_id', null);
            if ($upper === null) {
                $query = $db->prepare("SELECT COALESCE(MAX(p.id), 0) FROM emcore_procurement_notices p WHERE {$where}");
                $query->execute($scope['params']);
                $upper = (int)$query->fetchColumn();
            }
            if ($after > $upper) throw new EmcoreHttpException(422, 'موقعیت فهرست پشتیبان معتبر نیست.');
            $query = $db->prepare("SELECT COUNT(*) FROM emcore_procurement_notices p WHERE {$where} AND p.id <= :upper_id");
            $query->execute($scope['params'] + [':upper_id' => $upper]);
            $total = (int)$query->fetchColumn();
            $query = $db->prepare($select . ' AND p.id > :after_id AND p.id <= :upper_id ORDER BY p.id LIMIT 26');
            $query->execute($params + [':after_id' => $after, ':upper_id' => $upper]);
            $rows = $query->fetchAll();
            $more = count($rows) > 25;
            if ($more) array_pop($rows);
            $items = [];
            foreach (emcore_procurement_backup_records($db, $rows, $actor) as $record) {
                $items[] = ['id' => (string)$record['notice']['id'], 'revision' => $record['revision']];
            }
            $data = ['items' => $items, 'upper_id' => $upper, 'total' => $total, 'done' => !$more] + $clock;
        }
        $db->commit();
    } catch (Throwable $error) {
        if ($db->inTransaction()) $db->rollBack();
        throw $error;
    }
    emcore_json(['success' => true, 'data' => $data]);
}
