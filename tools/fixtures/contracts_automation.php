<?php
// Only loaded by the disposable fixture server.
return static function ($operation,$actor,$input) {
    $records = [
        '879' => ['id'=>'879','registry_number'=>'IN-120','incoming_number'=>'SUP-3','subject'=>'پاسخ ناظر نمونه','date'=>'1405/08/01'],
        '880' => ['id'=>'880','registry_number'=>'IN-121','incoming_number'=>'CLIENT-9','subject'=>'نامهٔ دسترسی محدود','date'=>'1405/08/13'],
        '881' => ['id'=>'881','registry_number'=>'IN-122','subject'=>'مسیر نامعتبر آزمایشی','date'=>'1405/08/23']
    ];
    if ($actor===str_repeat('2',32)) unset($records['880']);
    if ($operation==='search') {
        return array_values(array_filter($records,static function ($record) use ($input) {
            return mb_stripos($record[$input['by']] ?? '',$input['term'])!==false;
        }));
    }
    $id = $input['id'];
    if ($actor==='' || !isset($records[$id])) return null;
    $path = $id==='881' ? '//example.invalid/path' : '/fixture-letter?id='.$id;
    if ($actor===str_repeat('2',32)) $path.='&ref=2';
    return $records[$id]+['path'=>$path];
};
