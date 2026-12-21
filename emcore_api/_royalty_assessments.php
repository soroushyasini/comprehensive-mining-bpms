<?php

require_once __DIR__ . '/_royalty_correspondence.php';

function emcore_royalty_assessments_require_schema($db)
{
    $count = $db->query("SELECT COUNT(*) FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN
        ('emcore_royalty_assessments', 'emcore_royalty_assessment_details')")->fetchColumn();
    if ((int)$count !== 2) {
        throw new EmcoreHttpException(503, 'به‌روزرسانی پایگاه دادهٔ محاسبه‌نامه‌های قطعی کامل نشده است');
    }
}

function emcore_royalty_assessment_row($db, $mineId, $id, $lock = false)
{
    $stmt = $db->prepare('SELECT * FROM emcore_royalty_assessments
        WHERE mine_id = ? AND id = ?' . ($lock ? ' FOR UPDATE' : ''));
    $stmt->execute([$mineId, $id]);
    $row = $stmt->fetch();
    if (!$row) {
        throw new EmcoreHttpException(404, 'محاسبه‌نامه در این پرونده یافت نشد');
    }
    return $row;
}

// Keep exact decimal strings throughout; accept correctly grouped Persian/Latin numbers.
function emcore_royalty_decimal($value, $field, $required = false, $integerDigits = 20, $scale = 0, $signed = false)
{
    if ($value !== null && !is_string($value) && !is_int($value)) {
        throw new EmcoreHttpException(422, 'مقدار عددی نامعتبر است', [$field => 'invalid_number']);
    }
    $text = str_replace('٫', '.', emcore_mh_digits(trim((string)$value)));
    if ($text === '' && !$required) return null;
    $integer = '(?:[0-9]+|[0-9]{1,3}(?:[,٬][0-9]{3})+)';
    $fraction = '\.[0-9]{1,' . $scale . '}';
    $pattern = '/^' . ($signed ? '-?' : '') .
        ($scale ? '(?:' . $integer . '(?:' . $fraction . ')?|' . $fraction . ')' : $integer) . '$/uD';
    if (strlen($text) > 100 || !preg_match($pattern, $text)) {
        throw new EmcoreHttpException(422, 'مقدار عددی نامعتبر است', [$field => 'invalid_number']);
    }
    $text = str_replace([',', '٬'], '', $text);
    $negative = $text[0] === '-';
    $parts = explode('.', ltrim($text, '-'), 2);
    $whole = ltrim($parts[0], '0');
    if (strlen($whole) > $integerDigits) {
        throw new EmcoreHttpException(422, 'مقدار عددی بیش از محدودهٔ مجاز است', [$field => 'out_of_range']);
    }
    $result = ($whole === '' ? '0' : $whole) . (isset($parts[1]) ? '.' . $parts[1] : '');
    return $negative && preg_match('/[1-9]/', $result) ? '-' . $result : $result;
}

function emcore_royalty_money($value, $field, $required = false, $signed = false)
{
    return emcore_royalty_decimal($value, $field, $required, 20, 6, $signed);
}

// Preserve the existing API representation for whole amounts and keep fractional amounts exact.
function emcore_royalty_public_money($value)
{
    if ($value === null) return null;
    $text = (string)$value;
    return strpos($text, '.') === false ? $text : rtrim(rtrim($text, '0'), '.');
}

function emcore_royalty_require_money_schema($db, $table, $columns)
{
    $stmt = $db->prepare('SELECT COLUMN_NAME, NUMERIC_PRECISION, NUMERIC_SCALE FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND DATA_TYPE = \'decimal\'');
    $stmt->execute([$table]);
    $ready = [];
    foreach ($stmt->fetchAll() as $column) {
        if ((int)$column['NUMERIC_SCALE'] >= 6 && (int)$column['NUMERIC_PRECISION'] - (int)$column['NUMERIC_SCALE'] >= 20) {
            $ready[] = $column['COLUMN_NAME'];
        }
    }
    if (array_diff($columns, $ready)) {
        throw new EmcoreHttpException(503, 'مهاجرت ۰۴۰ برای ذخیرهٔ مبالغ اعشاری حقوق دولتی هنوز اجرا نشده است');
    }
}

function emcore_royalty_assessment_date($value)
{
    $date = emcore_mh_text($value, 10);
    return $date === '' ? null : emcore_mh_date($date, '9999-12-31')[0];
}

function emcore_royalty_assessment_input($input)
{
    $year = emcore_mh_digits(emcore_mh_text($input['performance_year'] ?? null, 4, true));
    if (!preg_match('/^1[34][0-9]{2}$/D', $year)) {
        throw new EmcoreHttpException(422, 'سال عملکرد شمسی نامعتبر است');
    }
    $start = emcore_royalty_assessment_date($input['period_start_fa'] ?? null);
    $end = emcore_royalty_assessment_date($input['period_end_fa'] ?? null);
    if ($start && $end && $start > $end) {
        throw new EmcoreHttpException(422, 'پایان دورهٔ عملکرد نباید پیش از شروع آن باشد');
    }
    $notice = emcore_mh_text($input['notice_number'] ?? null, 100);
    return [
        'performance_year' => (int)$year,
        'period_start_fa' => $start,
        'period_end_fa' => $end,
        'notice_number' => $notice === '' ? null : $notice,
        'notice_date_fa' => emcore_royalty_assessment_date($input['notice_date_fa'] ?? null),
        'royalty_amount' => emcore_royalty_money($input['royalty_amount'] ?? null, 'royalty_amount', true),
        'prior_debt' => emcore_royalty_money($input['prior_debt'] ?? null, 'prior_debt', false, true),
        'announced_balance' => emcore_royalty_money($input['announced_balance'] ?? null, 'announced_balance', false, true),
    ];
}

function emcore_royalty_assessment_detail_input($raw)
{
    $rows = is_string($raw) ? json_decode($raw, false, 8, JSON_BIGINT_AS_STRING) : null;
    if (!is_array($rows) || count($rows) > 100) {
        throw new EmcoreHttpException(422, 'جزئیات مواد معدنی نامعتبر است (حداکثر ۱۰۰ ردیف)');
    }
    $details = [];
    foreach ($rows as $row) {
        if (!is_object($row)) {
            throw new EmcoreHttpException(422, 'ردیف مادهٔ معدنی نامعتبر است');
        }
        $type = emcore_mh_text($row->mineral_type ?? null, 150);
        $detail = [
            'mineral_name' => emcore_mh_text($row->mineral_name ?? null, 150, true),
            'mineral_type' => $type === '' ? null : $type,
        ];
        foreach (['nominal_extraction', 'actual_extraction', 'considered_extraction', 'over_extraction',
            'actual_five_months'] as $field) {
            $detail[$field] = emcore_royalty_decimal($row->$field ?? null, $field, false, 15, 3);
        }
        foreach (['over_extraction_damage', 'base_price', 'royalty_amount'] as $field) {
            $detail[$field] = emcore_royalty_money($row->$field ?? null, $field);
        }
        $details[] = $detail;
    }
    return $details;
}

function emcore_royalty_assessment_details($db, $assessmentId)
{
    $stmt = $db->prepare('SELECT * FROM emcore_royalty_assessment_details WHERE assessment_id = ? ORDER BY sort_order');
    $stmt->execute([$assessmentId]);
    return $stmt->fetchAll();
}

function emcore_royalty_assessment_replace_details($db, $id, $details)
{
    $db->prepare('DELETE FROM emcore_royalty_assessment_details WHERE assessment_id = ?')->execute([$id]);
    $stmt = $db->prepare('INSERT INTO emcore_royalty_assessment_details
        (assessment_id, sort_order, mineral_name, mineral_type, nominal_extraction, actual_extraction,
         considered_extraction, over_extraction, actual_five_months, over_extraction_damage, base_price, royalty_amount)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    foreach ($details as $index => $detail) {
        $stmt->execute(array_merge([$id, $index + 1], array_values($detail)));
    }
}

function emcore_royalty_assessment_list($db, $mineId, $actor)
{
    // One statement keeps each assessment and its child rows at the same revision.
    $stmt = $db->prepare('SELECT a.*, d.sort_order, d.mineral_name, d.mineral_type, d.nominal_extraction,
        d.actual_extraction, d.considered_extraction, d.over_extraction, d.over_extraction_damage,
        d.actual_five_months, d.base_price, d.royalty_amount AS detail_royalty_amount
        FROM emcore_royalty_assessments a
        LEFT JOIN emcore_royalty_assessment_details d ON d.assessment_id = a.id
        WHERE a.mine_id = ? ORDER BY a.performance_year DESC, d.sort_order');
    $stmt->execute([$mineId]);
    $rows = $stmt->fetchAll();
    $connected = emcore_correspondence_enabled();
    $items = [];
    foreach ($rows as $row) {
        $id = (string)$row['id'];
        if (!isset($items[$id])) {
            $item = array_intersect_key($row, array_flip(['id', 'performance_year', 'period_start_fa', 'period_end_fa',
                'notice_number', 'notice_date_fa', 'royalty_amount', 'prior_debt', 'announced_balance', 'lock_version']));
            $item['id'] = $id;
            $item['lock_version'] = (int)$row['lock_version'];
            foreach (['royalty_amount', 'prior_debt', 'announced_balance'] as $field) {
                $item[$field] = emcore_royalty_public_money($item[$field]);
            }
            $item['details'] = [];
            $items[$id] = $item + emcore_royalty_letter_public($row['letter_id'], $actor, $connected);
        }
        if ($row['sort_order'] !== null) {
            $detail = array_intersect_key($row, array_flip(['mineral_name', 'mineral_type', 'nominal_extraction',
                'actual_extraction', 'considered_extraction', 'over_extraction', 'over_extraction_damage',
                'actual_five_months', 'base_price']));
            $detail['royalty_amount'] = $row['detail_royalty_amount'];
            foreach (['over_extraction_damage', 'base_price', 'royalty_amount'] as $field) {
                $detail[$field] = emcore_royalty_public_money($detail[$field]);
            }
            $items[$id]['details'][] = $detail;
        }
    }
    return ['items' => array_values($items), 'correspondence_available' => $connected];
}

function emcore_royalty_assessment_assert_year($db, $mineId, $year, $id)
{
    $stmt = $db->prepare('SELECT id FROM emcore_royalty_assessments WHERE mine_id = ? AND performance_year = ?');
    $stmt->execute([$mineId, $year]);
    $other = $stmt->fetchColumn();
    if ($other !== false && (string)$other !== (string)$id) {
        throw new EmcoreHttpException(409, 'محاسبه‌نامهٔ این سال قبلاً ثبت شده است. ردیف همان سال را ویرایش کنید');
    }
}

function emcore_royalty_assessment_letter($actor, $before, $input)
{
    $previous = $before && $before['letter_id'] !== null ? (string)$before['letter_id'] : null;
    if (!array_key_exists('letter_id', $input)) return $previous;
    $letter = emcore_correspondence_id($input['letter_id'], true);
    if ($letter !== $previous) {
        emcore_royalty_require_connection();
        if ($letter !== null) {
            emcore_correspondence_resolve($actor, $letter);
        } elseif ($previous !== null) {
            emcore_correspondence_resolve($actor, $previous, true);
        }
    }
    return $letter;
}

function emcore_royalty_assessment_write($db, $mineId, $actor, $action)
{
    $create = $action === 'assessment_create';
    $delete = $action === 'assessment_delete';
    $id = $create ? null : emcore_positive_id('id');
    $version = $create ? null : emcore_positive_id('lock_version');
    if (!$delete) {
        emcore_royalty_require_money_schema($db, 'emcore_royalty_assessments', ['royalty_amount', 'prior_debt', 'announced_balance']);
        emcore_royalty_require_money_schema($db, 'emcore_royalty_assessment_details', ['over_extraction_damage', 'base_price', 'royalty_amount']);
    }
    $fields = $delete ? [] : emcore_royalty_assessment_input($_POST);
    // Omitted details preserve an existing assessment; a supplied empty array clears them.
    $details = !$delete && array_key_exists('details', $_POST)
        ? emcore_royalty_assessment_detail_input($_POST['details']) : null;
    $db->beginTransaction();
    try {
        emcore_royalties_mine($db, $mineId, true);
        $before = $create ? null : emcore_royalty_assessment_row($db, $mineId, $id, true);
        if ($before && (int)$before['lock_version'] !== $version) {
            throw new EmcoreHttpException(409, 'این محاسبه‌نامه تغییر کرده است. فهرست را دوباره دریافت کنید');
        }
        if ($before) {
            $before['details'] = emcore_royalty_assessment_details($db, $id);
        }
        if ($delete) {
            if ($before['letter_id'] !== null) {
                emcore_royalty_assessment_letter($actor, $before, ['letter_id' => '']);
            }
            $db->prepare('DELETE FROM emcore_royalty_assessments WHERE id = ?')->execute([$id]);
            emcore_audit(EMCORE_ROYALTIES_MODULE, 'delete', 'royalty_assessment', $id, $before, null);
            $db->commit();
            return ['id' => (string)$id];
        }
        emcore_royalty_assessment_assert_year($db, $mineId, $fields['performance_year'], $id);
        $fields['letter_id'] = emcore_royalty_assessment_letter($actor, $before, $_POST);
        if ($create) {
            $stmt = $db->prepare('INSERT INTO emcore_royalty_assessments
                (mine_id, performance_year, period_start_fa, period_end_fa, notice_number, notice_date_fa,
                 royalty_amount, prior_debt, announced_balance, letter_id, created_by_usr_uid)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
            $stmt->execute(array_merge([$mineId], array_values($fields), [$actor]));
            $id = $db->lastInsertId();
        } else {
            $stmt = $db->prepare('UPDATE emcore_royalty_assessments SET performance_year = ?, period_start_fa = ?,
                period_end_fa = ?, notice_number = ?, notice_date_fa = ?, royalty_amount = ?, prior_debt = ?,
                announced_balance = ?, letter_id = ?, updated_by_usr_uid = ?, lock_version = lock_version + 1 WHERE id = ?');
            $stmt->execute(array_merge(array_values($fields), [$actor, $id]));
        }
        if ($details !== null) emcore_royalty_assessment_replace_details($db, $id, $details);
        $after = emcore_royalty_assessment_row($db, $mineId, $id);
        $after['details'] = emcore_royalty_assessment_details($db, $id);
        emcore_audit(EMCORE_ROYALTIES_MODULE, $create ? 'create' : 'update', 'royalty_assessment', $id, $before, $after);
        $db->commit();
        return ['id' => (string)$id, 'lock_version' => (int)$after['lock_version']];
    } catch (Throwable $error) {
        if ($db->inTransaction()) $db->rollBack();
        throw $error;
    }
}
