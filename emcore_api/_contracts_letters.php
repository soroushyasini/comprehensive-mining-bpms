<?php
require_once __DIR__.'/_contracts_automation.php';

// A configured provider may replace the same-workspace database adapter.
function ct_letter_adapter()
{
    static $initialized = false, $adapter;
    if ($initialized) return $adapter;
    $initialized = true;
    $file = getenv('EMCORE_CONTRACTS_AUTOMATION_ADAPTER');
    if (!$file) {
        if (!ct_automation_enabled()) return null;
        return $adapter=ct_automation_database_adapter();
    }
    $path = realpath($file);
    if (!$path || !is_file($path) || !is_readable($path)) ct_fail(503,'رابط مکاتبات در دسترس نیست');
    $adapter = require $path;
    if (!is_callable($adapter)) ct_fail(503,'رابط مکاتبات در دسترس نیست');
    return $adapter;
}

function ct_letter_enabled()
{
    return (bool)getenv('EMCORE_CONTRACTS_AUTOMATION_ADAPTER') || ct_automation_enabled();
}

function ct_letter_request($action,$input)
{
    $adapter = ct_letter_adapter();
    if (!$adapter) ct_fail(503,'اتصال به سامانهٔ مکاتبات هنوز فعال نشده است');
    try {
        return $adapter($action,ct_actor(),$input);
    } catch (Throwable $e) {
        ct_fail(503,'ارتباط با سامانهٔ مکاتبات برقرار نشد');
    }
}

function ct_letter_id($value,$optional=false)
{
    if ($optional && ($value===null || $value==='')) return null;
    if ((!is_int($value) && !is_string($value)) || !preg_match('/^[1-9][0-9]{0,19}$/D',(string)$value)
        || strlen((string)$value)===20 && strcmp((string)$value,'18446744073709551615')>0) ct_fail(422,'شناسهٔ نامه نامعتبر است');
    return (string)$value;
}

function ct_letter_registries($input)
{
    $term = ct_text($input['term'] ?? null,100) ?? '';
    $rows = ct_letter_request('registries',['term'=>$term,'limit'=>25]);
    if (!is_array($rows)) ct_fail(503,'پاسخ جست‌وجوی دبیرخانه معتبر نیست');
    $items = [];
    foreach (array_slice($rows,0,25) as $row) {
        if (!is_array($row)) ct_fail(503,'پاسخ جست‌وجوی دبیرخانه معتبر نیست');
        $items[] = ['id'=>ct_letter_id($row['id'] ?? null),'name'=>ct_text($row['name'] ?? null,250,true)];
    }
    return ['items'=>$items];
}

function ct_letter_search($input)
{
    $rows = ct_letter_request('search',['registry_id'=>ct_letter_id($input['registry_id'] ?? null),
        'term'=>ct_text($input['term'] ?? null,100) ?? '','limit'=>25]);
    if (!is_array($rows)) ct_fail(503,'پاسخ جست‌وجوی مکاتبات معتبر نیست');
    $items = [];
    foreach (array_slice($rows,0,25) as $row) {
        if (!is_array($row)) ct_fail(503,'پاسخ جست‌وجوی مکاتبات معتبر نیست');
        $id = ct_letter_id($row['id'] ?? null);
        $item = ct_letter_metadata($row);
        $subject = trim(preg_replace('/\s+/u',' ',$item['subject']) ?? '');
        $items[$id] = ['id'=>$id,'registry_number'=>$item['registry_number'],
            'subject'=>mb_strlen($subject)>96 ? mb_substr($subject,0,96).'…' : $subject];
    }
    return ['items'=>array_values($items)];
}

function ct_letter_metadata($row)
{
    $item = [];
    foreach (['registry_name'=>250,'registry_number'=>100,'subject'=>250] as $field=>$max) {
        $item[$field] = is_string($row[$field] ?? null) ? mb_substr($row[$field],0,$max) : '';
    }
    return $item;
}

function ct_letter_resolve($letter,$allowMissing=false)
{
    $row = ct_letter_request('resolve',['id'=>$letter]);
    if ($row === null && $allowMissing) return null;
    if ($row === null) ct_fail(404,'نامه برای این کاربر قابل نمایش نیست');
    if (!is_array($row)) ct_fail(503,'پاسخ مکاتبات معتبر نیست');
    return ct_letter_metadata($row);
}

function ct_letter_list($id,$input)
{
    [$limit,$offset] = ct_page($input);
    $page = ct_project_page('SELECT id,automation_letter_id FROM emcore_contract_letters WHERE contract_id=? AND removed_at IS NULL
        ORDER BY id DESC',[$id],$limit,$offset);
    $rows = [];
    foreach ($page['items'] as $link) {
        $row = ct_letter_resolve((string)$link['automation_letter_id'],true);
        if (!$row) continue;
        $rows[] = ['id'=>$link['id']]+$row;
    }
    $page['items']=$rows;
    return $page;
}

function ct_letter_reference($letter)
{
    if ($letter===null || !ct_letter_enabled()) return null;
    try {
        $row = ct_letter_resolve((string)$letter,true);
        return $row ? ['registry_name'=>$row['registry_name'],'registry_number'=>$row['registry_number']] : null;
    } catch (EmcoreHttpException $e) {
        // A disconnected source must still leave local evidence and dates readable.
        return null;
    }
}

function ct_letter_write($action,$id,$input)
{
    if ($action==='letter_link') {
        $letter = ct_letter_id($input['letter_id'] ?? null);
        ct_letter_resolve($letter);
        $link = ct_one('SELECT id,removed_at FROM emcore_contract_letters WHERE contract_id=? AND automation_letter_id=?',[$id,$letter]);
        if ($link && $link['removed_at']===null) return ['id'=>$link['id']];
        $fields = ['created_by'=>ct_actor(),'created_at'=>ct_now()];
        if ($link) {
            $linkId = $link['id'];
            ct_patch('letters',$linkId,$fields+['removed_by'=>null,'removed_at'=>null]);
        } else {
            $linkId = ct_insert('letters',$fields+['contract_id'=>$id,'automation_letter_id'=>$letter]);
        }
        ct_audit('letters',$linkId,$link ?: null,$fields,$id,$action);
    } else {
        $link = ct_one('SELECT id,created_at FROM emcore_contract_letters WHERE contract_id=? AND id=? AND removed_at IS NULL',
            [$id,ct_id($input['id'] ?? null)]);
        if (!$link) ct_fail(404,'پیوند نامه یافت نشد');
        $linkId = $link['id'];
        $fields = ['removed_by'=>ct_actor(),'removed_at'=>ct_now()];
        ct_patch('letters',$linkId,$fields);
        ct_audit('letters',$linkId,$link,$fields+['reason'=>ct_text($input['reason'] ?? null,500,true)],$id,$action,'update');
    }
    return ['id'=>$linkId];
}
