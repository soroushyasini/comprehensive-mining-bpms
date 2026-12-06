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

function emcore_correspondence_database_adapter()
{
    return static function ($operation,$actor,$input) {
        $visible = "l.letter_type IN ('import','export','internal') AND l.draft=0
            AND l.security NOT IN ('secret','hard_secret')
            AND EXISTS (SELECT 1 FROM auto_based_info s WHERE s.value=l.security AND s.type='security_type' AND s.deleted=0
                AND (s.value IN ('normal','ordinary') OR s.name IN ('عادی','معمولی')))
            AND EXISTS (
                SELECT 1 FROM auto_letter_receiver r WHERE r.letter_id=l.id AND (
                    r.from_user=? OR r.to_user=? OR EXISTS (
                        SELECT 1 FROM auto_dabirkhaneh_user du WHERE du.dabirkhaneh_id=l.dabirkhaneh_id
                            AND du.USR_UID=? AND du.deleted=0 AND du.supervisor=1
                    )
                )
            )";
        $actorScope = [$actor,$actor,$actor];

        if ($operation==='registries') {
            $limit = max(1,min(25,(int)$input['limit']));
            return emcore_correspondence_rows("SELECT CAST(d.id AS CHAR) AS id,d.name FROM auto_dabirkhaneh d
                WHERE d.deleted=0 AND d.name LIKE ? ESCAPE '!'
                AND EXISTS (SELECT 1 FROM auto_letter l WHERE l.dabirkhaneh_id=d.id AND l.number<>'' AND $visible)
                ORDER BY d.name,d.id LIMIT $limit",array_merge([emcore_correspondence_like($input['term'])],$actorScope));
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

function emcore_correspondence_resolve($actor,$letter,$allowMissing=false)
{
    static $cache = [];
    if (!array_key_exists($letter, $cache[$actor] ?? [])) {
        $cache[$actor][$letter] = emcore_correspondence_request('resolve',$actor,['id'=>$letter]);
    }
    $row = $cache[$actor][$letter];
    if ($row === null && $allowMissing) return null;
    if ($row === null) throw new EmcoreHttpException(404,'نامه برای این کاربر قابل نمایش نیست');
    if (!is_array($row)) throw new EmcoreHttpException(503,'پاسخ مکاتبات معتبر نیست');
    return emcore_correspondence_metadata($row);
}
