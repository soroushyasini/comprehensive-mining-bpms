<?php
// Disposable adapter with two distinct stable IDs sharing the same registry number.
return static function ($operation, $actor, $input) {
    $flags = emcore_db()->query('SELECT * FROM fixture_flags WHERE id=1')->fetch();
    if ($flags['fail_letters']) {
        throw new RuntimeException('Fixture correspondence service unavailable');
    }
    $letters = [
        ['id'=>'879','registry_id'=>'11','registry_name'=>'دبیرخانهٔ نمونهٔ الف','registry_number'=>'IN-120',
            'subject'=>'پاسخ ناظر نمونه','organization_id'=>'41','organization'=>'شرکت شرق'],
        ['id'=>'880','registry_id'=>'11','registry_name'=>'دبیرخانهٔ نمونهٔ الف','registry_number'=>'IN-121',
            'subject'=>'نامهٔ دسترسی محدود','organization_id'=>'41','organization'=>'شرکت شرق'],
        ['id'=>'18446744073709551614','registry_id'=>'12','registry_name'=>'دبیرخانهٔ نمونهٔ ب','registry_number'=>'IN-120',
            'subject'=>'نامهٔ دبیرخانهٔ دوم','organization_id'=>'42','organization'=>'شرکت کویر']
    ];
    $letters = array_values(array_filter($letters, static function ($row) use ($actor, $flags) {
        return $row['id'] !== '880' || (!$flags['revoke_letter'] && $actor === str_repeat('1', 32));
    }));
    if ($operation === 'registries' || $operation === 'organizations') {
        $key = $operation === 'registries' ? 'registry' : 'organization';
        $options = [];
        foreach ($letters as $letter) {
            $name = $letter[$key === 'registry' ? 'registry_name' : 'organization'];
            if (mb_stripos($name, $input['term']) !== false) {
                $options[$letter[$key . '_id']] = ['id'=>$letter[$key . '_id'], 'name'=>$name];
            }
        }
        return array_values($options);
    }
    if ($operation === 'browse') {
        $rows = [];
        foreach ($letters as $letter) {
            if ($input['registry_id'] && $input['registry_id'] !== $letter['registry_id']) continue;
            if ($input['organization_id'] && $input['organization_id'] !== $letter['organization_id']) continue;
            if (mb_stripos(implode(' ', $letter), emcore_mh_digits($input['term'])) === false) continue;
            $rows[] = $letter + ['type'=>'import','date'=>'2026-11-24','status'=>'0','tag'=>'پیگیری'];
        }
        return array_slice($rows, $input['offset'], $input['limit']);
    }
    if ($operation !== 'resolve') {
        throw new RuntimeException('Unexpected fixture operation');
    }
    foreach ($letters as $letter) {
        if ($letter['id'] === $input['id']) return $letter;
    }
    return null;
};
