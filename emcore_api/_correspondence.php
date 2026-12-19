<?php

require_once __DIR__ . '/_mine_history_domain.php';

function emcore_correspondence_rows($sql, $params)
{
    $statement = emcore_db()->prepare($sql);
    $statement->execute($params);
    return $statement->fetchAll();
}

function emcore_correspondence_database_enabled()
{
    static $enabled;
    if ($enabled===null) {
        $value = getenv('EMCORE_CONTRACTS_AUTOMATION_ENABLED');
        $file = __DIR__.'/emcore_config.php';
        $local = $value===false && is_file($file) ? require $file : [];
        $enabled = filter_var($value!==false ? $value : ($local['contracts_automation_enabled'] ?? false),FILTER_VALIDATE_BOOLEAN);
    }
    return $enabled;
}

function emcore_correspondence_like($value)
{
    return '%'.strtr($value,['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
}

function emcore_correspondence_terms($text)
{
    $latin=emcore_mh_digits($text);
    return array_values(array_unique([$text,$latin,
        strtr($latin,array_combine(str_split('0123456789'),preg_split('//u','۰۱۲۳۴۵۶۷۸۹',-1,PREG_SPLIT_NO_EMPTY))),
        strtr($latin,array_combine(str_split('0123456789'),preg_split('//u','٠١٢٣٤٥٦٧٨٩',-1,PREG_SPLIT_NO_EMPTY)))]));
}

function emcore_correspondence_match($columns,$term,&$args)
{
    $parts=[];
    foreach ($columns as $column) {
        foreach (emcore_correspondence_terms($term) as $variant) {
            $parts[]="$column LIKE ? ESCAPE '!'";
            $args[]=emcore_correspondence_like($variant);
        }
    }
    return '('.implode(' OR ',$parts).')';
}

function emcore_correspondence_database_adapter()
{
    return static function ($operation,$actor,$input) {
        $registered = "l.letter_type IN ('import','export','internal') AND l.draft=0
            AND l.security NOT IN ('secret','hard_secret')
            AND EXISTS (SELECT 1 FROM auto_based_info s WHERE s.value=l.security AND s.type='security_type' AND s.deleted=0
                AND (s.value IN ('normal','ordinary') OR s.name IN ('عادی','معمولی')))";
        $visible = "$registered
            AND EXISTS (
                SELECT 1 FROM auto_letter_receiver r WHERE r.letter_id=l.id AND (
                    r.from_user=? OR r.to_user=? OR EXISTS (
                        SELECT 1 FROM auto_dabirkhaneh_user du WHERE du.dabirkhaneh_id=l.dabirkhaneh_id
                            AND du.USR_UID=? AND du.deleted=0 AND du.supervisor=1
                    )
                )
            )";
        $actorScope = [$actor,$actor,$actor];

        // Only used after the contracts module verifies an existing link.
        if ($operation==='resolve_linked') {
            $link = emcore_correspondence_rows("SELECT CAST(l.id AS CHAR) AS id,l.number AS registry_number,d.name AS registry_name,l.subject
                FROM auto_letter l JOIN auto_dabirkhaneh d ON d.id=l.dabirkhaneh_id
                WHERE l.number<>'' AND $registered AND l.id=?",[$input['id']]);
            return $link[0] ?? null;
        }

        if ($operation==='registries') {
            $limit = max(1,min(25,(int)$input['limit']));
            return emcore_correspondence_rows("SELECT CAST(d.id AS CHAR) AS id,d.name FROM auto_dabirkhaneh d
                WHERE d.deleted=0 AND d.name LIKE ? ESCAPE '!'
                AND EXISTS (SELECT 1 FROM auto_letter l WHERE l.dabirkhaneh_id=d.id AND l.number<>'' AND $visible)
                ORDER BY d.name,d.id LIMIT $limit",array_merge([emcore_correspondence_like($input['term'])],$actorScope));
        }
        if ($operation==='organizations') {
            $args=[];
            $match=emcore_correspondence_match(['o.name'],$input['term'],$args);
            return emcore_correspondence_rows("SELECT CAST(o.id AS CHAR) AS id,o.name FROM auto_organization o
                WHERE o.deleted=0 AND $match AND EXISTS (
                    SELECT 1 FROM auto_letter l JOIN auto_dabirkhaneh d ON d.id=l.dabirkhaneh_id AND d.deleted=0
                    WHERE l.organization_id=o.id AND l.number<>'' AND $visible)
                ORDER BY o.name,o.id LIMIT 25",array_merge($args,$actorScope));
        }
        if ($operation==='browse') {
            $args=$actorScope;
            $filters=[];
            foreach (['registry_id'=>'l.dabirkhaneh_id','organization_id'=>'o.id','type'=>'l.letter_type','status'=>'l.status'] as $field=>$column) {
                if ($input[$field]===null || $input[$field]==='') continue;
                $filters[]="$column=?";
                $args[]=$input[$field];
            }
            foreach (['from_date'=>'l.letter_date>=?','to_date'=>'l.letter_date<=?',
                'inbound_from'=>"l.letter_type='import' AND l.internal_letter_date>=?",'inbound_to'=>"l.letter_type='import' AND l.internal_letter_date<=?"] as $field=>$sql) {
                if ($input[$field]===null) continue;
                $filters[]=$sql;
                $args[]=$input[$field];
            }
            foreach (preg_split('/\s+/u',$input['term'],-1,PREG_SPLIT_NO_EMPTY) as $term) {
                $filters[]=emcore_correspondence_match(['l.number','l.internal_letter_number','l.subject','o.name'],$term,$args);
            }
            if ($input['inbound_number']!=='') {
                $filters[]="l.letter_type='import'";
                $number=preg_replace('~[\s/_-]+~u','',$input['inbound_number']);
                $normalized="REPLACE(REPLACE(REPLACE(REPLACE(l.internal_letter_number,' ',''),'/',''),'-',''),'_','')";
                $filters[]=$number!=='' ? emcore_correspondence_match([$normalized],$number,$args) : '1=0';
            }
            if ($input['tag']!=='') $filters[]=emcore_correspondence_match(['l.letter_tag'],$input['tag'],$args);
            $where=$filters ? ' AND '.implode(' AND ',$filters) : '';
            $offset=(int)$input['offset'];
            return emcore_correspondence_rows("SELECT CAST(l.id AS CHAR) AS id,l.number AS registry_number,d.name AS registry_name,
                l.subject,l.letter_type AS type,l.letter_date AS date,l.internal_letter_number AS inbound_number,
                l.internal_letter_date AS inbound_date,l.letter_tag AS tag,l.status,o.name AS organization
                FROM auto_letter l JOIN auto_dabirkhaneh d ON d.id=l.dabirkhaneh_id AND d.deleted=0
                LEFT JOIN auto_organization o ON o.id=l.organization_id AND o.deleted=0
                WHERE l.number<>'' AND $visible $where ORDER BY l.letter_date DESC,l.id DESC LIMIT 26 OFFSET $offset",$args);
        }
        $select = "SELECT CAST(l.id AS CHAR) AS id,l.number AS registry_number,d.name AS registry_name,l.subject
            FROM auto_letter l JOIN auto_dabirkhaneh d ON d.id=l.dabirkhaneh_id WHERE l.number<>'' AND $visible";
        if ($operation==='search') {
            $limit = max(1,min(25,(int)$input['limit']));
            $term = $input['term'];
            return emcore_correspondence_rows($select." AND l.dabirkhaneh_id=? AND d.deleted=0
                AND (l.number LIKE ? ESCAPE '!' OR l.number LIKE ? ESCAPE '!')
                ORDER BY l.letter_date DESC,l.id DESC LIMIT $limit",
                array_merge($actorScope,[$input['registry_id'],emcore_correspondence_like($term),emcore_correspondence_like(emcore_mh_digits($term))]));
        }
        if ($operation!=='resolve') throw new LogicException('Unknown correspondence operation');
        $link = emcore_correspondence_rows($select.' AND l.id=?',array_merge($actorScope,[$input['id']]));
        return $link[0] ?? null;
    };
}

function emcore_correspondence_organizations($actor,$input)
{
    $rows=emcore_correspondence_request('organizations',$actor,['term'=>emcore_mh_text($input['term'] ?? null,100) ?? '','limit'=>25]);
    if (!is_array($rows)) throw new EmcoreHttpException(503,'فهرست سازمان‌ها در رابط مکاتبات در دسترس نیست');
    return ['items'=>array_map(static function ($row) {
        return ['id'=>emcore_correspondence_id($row['id'] ?? null),'name'=>emcore_mh_text($row['name'] ?? null,150,true)];
    },array_slice($rows,0,25))];
}

function emcore_correspondence_browse($actor,$input)
{
    $filters=[];
    foreach (['term'=>150,'inbound_number'=>100,'tag'=>100] as $key=>$max) $filters[$key]=emcore_mh_text($input[$key] ?? null,$max) ?? '';
    foreach (['registry_id','organization_id'] as $key) $filters[$key]=emcore_correspondence_id($input[$key] ?? null,true);
    $filters['type']=$input['type'] ?? '';
    $filters['status']=$input['status'] ?? '';
    if (!in_array($filters['type'],['','import','export','internal'],true) || !in_array($filters['status'],['','0','1'],true)) {
        throw new EmcoreHttpException(422,'نوع یا وضعیت نامه نامعتبر است');
    }
    foreach (['from_date','to_date','inbound_from','inbound_to'] as $key) {
        $date=emcore_mh_text($input[$key] ?? null,10);
        $filters[$key]=$date ? emcore_mh_date(str_replace('-','/',$date),'9999-12-31')[1] : null;
    }
    foreach ([['from_date','to_date'],['inbound_from','inbound_to']] as [$start,$end]) {
        if ($filters[$start] && $filters[$end] && $filters[$start]>$filters[$end]) throw new EmcoreHttpException(422,'بازهٔ تاریخ نامعتبر است');
    }
    $offset=emcore_mh_int($input['offset'] ?? 0,true);
    $rows=emcore_correspondence_request('browse',$actor,$filters+['offset'=>$offset,'limit'=>26]);
    if (!is_array($rows)) throw new EmcoreHttpException(503,'جست‌وجوی چندفیلدی در رابط مکاتبات در دسترس نیست');
    $items=[];
    foreach (array_slice($rows,0,25) as $row) {
        $item=emcore_correspondence_metadata($row)+['id'=>emcore_correspondence_id($row['id'] ?? null)];
        foreach (['type'=>20,'date'=>10,'inbound_number'=>100,'inbound_date'=>10,'tag'=>250,'organization'=>150,'status'=>1] as $field=>$max) {
            $item[$field]=isset($row[$field]) && is_scalar($row[$field]) ? mb_substr((string)$row[$field],0,$max) : '';
        }
        if ($item['type']!=='import') $item['inbound_number']=$item['inbound_date']='';
        $items[]=$item;
    }
    return ['items'=>$items,'more'=>count($rows)>25];
}

// A configured provider may replace the same-workspace database adapter.
function emcore_correspondence_adapter()
{
    static $initialized = false, $adapter;
    if ($initialized) return $adapter;
    $file = getenv('EMCORE_CONTRACTS_AUTOMATION_ADAPTER');
    if (!$file) {
        $initialized = true;
        if (!emcore_correspondence_database_enabled()) return null;
        return $adapter=emcore_correspondence_database_adapter();
    }
    $path = realpath($file);
    if (!$path || !is_file($path) || !is_readable($path)) throw new EmcoreHttpException(503,'رابط مکاتبات در دسترس نیست');
    try {
        $provider = require $path;
    } catch (Throwable $exception) {
        throw new EmcoreHttpException(503, 'رابط مکاتبات در دسترس نیست');
    }
    if (!is_callable($provider)) throw new EmcoreHttpException(503,'رابط مکاتبات در دسترس نیست');
    $initialized = true;
    return $adapter = $provider;
}

function emcore_correspondence_enabled()
{
    return (bool)getenv('EMCORE_CONTRACTS_AUTOMATION_ADAPTER') || emcore_correspondence_database_enabled();
}

function emcore_correspondence_request($action,$actor,$input)
{
    $adapter = emcore_correspondence_adapter();
    if (!$adapter) throw new EmcoreHttpException(503,'اتصال به سامانهٔ مکاتبات هنوز فعال نشده است');
    try {
        return $adapter($action,$actor,$input);
    } catch (Throwable $e) {
        throw new EmcoreHttpException(503,'ارتباط با سامانهٔ مکاتبات برقرار نشد');
    }
}

function emcore_correspondence_id($value,$optional=false)
{
    if ($optional && ($value===null || $value==='')) return null;
    if ((!is_int($value) && !is_string($value)) || !preg_match('/^[1-9][0-9]{0,19}$/D',(string)$value)
        || strlen((string)$value)===20 && strcmp((string)$value,'18446744073709551615')>0) throw new EmcoreHttpException(422,'شناسهٔ نامه نامعتبر است');
    return (string)$value;
}

function emcore_correspondence_registries($actor,$input)
{
    $term = emcore_mh_text($input['term'] ?? null,100) ?? '';
    $rows = emcore_correspondence_request('registries',$actor,['term'=>$term,'limit'=>25]);
    if (!is_array($rows)) throw new EmcoreHttpException(503,'پاسخ جست‌وجوی دبیرخانه معتبر نیست');
    $items = [];
    foreach (array_slice($rows,0,25) as $row) {
        if (!is_array($row)) throw new EmcoreHttpException(503,'پاسخ جست‌وجوی دبیرخانه معتبر نیست');
        $items[] = ['id'=>emcore_correspondence_id($row['id'] ?? null),'name'=>emcore_mh_text($row['name'] ?? null,250,true)];
    }
    return ['items'=>$items];
}

function emcore_correspondence_search($actor,$input)
{
    $rows = emcore_correspondence_request('search',$actor,['registry_id'=>emcore_correspondence_id($input['registry_id'] ?? null),
        'term'=>emcore_mh_text($input['term'] ?? null,100) ?? '','limit'=>25]);
    if (!is_array($rows)) throw new EmcoreHttpException(503,'پاسخ جست‌وجوی مکاتبات معتبر نیست');
    $items = [];
    foreach (array_slice($rows,0,25) as $row) {
        if (!is_array($row)) throw new EmcoreHttpException(503,'پاسخ جست‌وجوی مکاتبات معتبر نیست');
        $id = emcore_correspondence_id($row['id'] ?? null);
        $item = emcore_correspondence_metadata($row);
        $subject = trim(preg_replace('/\s+/u',' ',$item['subject']) ?? '');
        $items[$id] = ['id'=>$id,'registry_number'=>$item['registry_number'],
            'subject'=>mb_strlen($subject)>96 ? mb_substr($subject,0,96).'…' : $subject];
    }
    return ['items'=>array_values($items)];
}

function emcore_correspondence_metadata($row)
{
    $item = [];
    foreach (['registry_name'=>250,'registry_number'=>100,'subject'=>250] as $field=>$max) {
        $item[$field] = is_string($row[$field] ?? null) ? mb_substr($row[$field],0,$max) : '';
    }
    return $item;
}

function emcore_correspondence_resolve($actor,$letter,$allowMissing=false,$linked=false)
{
    static $cache = [];
    $operation = $linked ? 'resolve_linked' : 'resolve';
    if (!array_key_exists($letter, $cache[$operation][$actor] ?? [])) {
        $cache[$operation][$actor][$letter] = emcore_correspondence_request($operation,$actor,['id'=>$letter]);
    }
    $row = $cache[$operation][$actor][$letter];
    if ($row === null && $allowMissing) return null;
    if ($row === null) throw new EmcoreHttpException(404,'نامه برای این کاربر قابل نمایش نیست');
    if (!is_array($row)) throw new EmcoreHttpException(503,'پاسخ مکاتبات معتبر نیست');
    return emcore_correspondence_metadata($row);
}
