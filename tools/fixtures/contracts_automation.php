<?php
// Only loaded by the disposable fixture server.
return static function ($operation,$actor,$input) {
    $records = [
        '879' => ['id'=>'879','registry_id'=>'11','registry_name'=>'دبیرخانهٔ نمونهٔ الف','registry_number'=>'IN-120','subject'=>'پاسخ ناظر نمونه'],
        '880' => ['id'=>'880','registry_id'=>'11','registry_name'=>'دبیرخانهٔ نمونهٔ الف','registry_number'=>'IN-121','subject'=>'نامهٔ دسترسی محدود'],
        '881' => ['id'=>'881','registry_id'=>'12','registry_name'=>'دبیرخانهٔ نمونهٔ ب','registry_number'=>'IN-122','subject'=>'نامهٔ دبیرخانهٔ دوم']
    ];
    $restrictedActors = [str_repeat('2',32),str_repeat('3',32),str_repeat('5',32)];
    if ($operation!=='resolve_linked' && in_array($actor,$restrictedActors,true)) unset($records['880']);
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
    if ($operation==='organizations' || $operation==='browse') {
        $extra=[
            '879'=>['type'=>'import','date'=>'2026-11-24','inbound_number'=>'09/2002','inbound_date'=>'2026-11-23','tag'=>'گزارش هفتگی','status'=>'0','organization_id'=>'41','organization'=>'پیمانکار نمونهٔ شرق'],
            '880'=>['type'=>'export','date'=>'2026-11-23','inbound_number'=>'','inbound_date'=>'','tag'=>'پیگیری','status'=>'0','organization_id'=>'41','organization'=>'پیمانکار نمونهٔ شرق'],
            '881'=>['type'=>'export','date'=>'2026-11-22','inbound_number'=>'','inbound_date'=>'','tag'=>'پیگیری','status'=>'1','organization_id'=>'42','organization'=>'شرکت نمونهٔ کویر']
        ];
        foreach ($records as $key=>&$record) $record += $extra[$key];
        unset($record);
        if ($operation==='organizations') {
            $organizations=[];
            foreach ($records as $record) if (mb_stripos($record['organization'],$input['term'])!==false) {
                $organizations[$record['organization_id']]=['id'=>$record['organization_id'],'name'=>$record['organization']];
            }
            return array_values($organizations);
        }
        $rows=array_filter($records,static function($record) use ($input) {
            foreach (['type','status','registry_id','organization_id'] as $key) {
                if ($input[$key]!==null && $input[$key]!=='' && $record[$key]!==$input[$key]) return false;
            }
            $digits=static function($value) { return strtr($value,['۰'=>'0','۱'=>'1','۲'=>'2','۳'=>'3','۴'=>'4','۵'=>'5','۶'=>'6','۷'=>'7','۸'=>'8','۹'=>'9']); };
            foreach (['inbound_number','tag'] as $field) if (mb_stripos($record[$field],$digits($input[$field]))===false) return false;
            foreach (['from_date'=>['date',1],'to_date'=>['date',-1],'inbound_from'=>['inbound_date',1],'inbound_to'=>['inbound_date',-1]] as $key=>[$field,$direction]) {
                if ($input[$key] && (!$record[$field] || $direction*strcmp($record[$field],$input[$key])<0)) return false;
            }
            return mb_stripos(implode(' ',[$record['registry_number'],$record['subject'],$record['organization'],$record['inbound_number']]),$digits($input['term']))!==false;
        });
        return array_slice(array_values($rows),$input['offset'],$input['limit']);
    }
    return $records[$input['id']] ?? null;
};
