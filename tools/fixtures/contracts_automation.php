<?php
// Only loaded by the disposable fixture server.
return static function ($operation,$actor,$input) {
    $records = [
        '879' => ['id'=>'879','registry_id'=>'11','registry_name'=>'دبیرخانهٔ نمونهٔ الف','registry_number'=>'IN-120','subject'=>'پاسخ ناظر نمونه'],
        '880' => ['id'=>'880','registry_id'=>'11','registry_name'=>'دبیرخانهٔ نمونهٔ الف','registry_number'=>'IN-121','subject'=>'نامهٔ دسترسی محدود'],
        '881' => ['id'=>'881','registry_id'=>'12','registry_name'=>'دبیرخانهٔ نمونهٔ ب','registry_number'=>'IN-122','subject'=>'نامهٔ دبیرخانهٔ دوم']
    ];
    if ($actor===str_repeat('2',32)) unset($records['880']);
    if ($operation==='registries') {
        $offices=[['id'=>'11','name'=>'دبیرخانهٔ نمونهٔ الف'],['id'=>'12','name'=>'دبیرخانهٔ نمونهٔ ب']];
        return array_values(array_filter($offices,static function ($office) use ($input) {
            return mb_stripos($office['name'],$input['term'])!==false;
        }));
    }
    if ($operation==='search') {
        return array_values(array_filter($records,static function ($record) use ($input) {
            return $record['registry_id']===$input['registry_id']
                && mb_stripos($record['registry_number'],$input['term'])!==false;
        }));
    }
    return $records[$input['id']] ?? null;
};
