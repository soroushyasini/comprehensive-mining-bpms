<?php

// This file takes an adapter installed by the organization. The adapter authenticates
// the current user in Automation and authorizes each search hit and each resolved route.
function ct_letter_adapter()
{
    static $initialized = false, $adapter;
    if ($initialized) return $adapter;
    $initialized = true;
    $file = getenv('EMCORE_CONTRACTS_AUTOMATION_ADAPTER');
    if (!$file) return null;
    $path = realpath($file);
    if (!$path || !is_file($path) || !is_readable($path)) ct_fail(503,'رابط مکاتبات در دسترس نیست');
    $adapter = require $path;
    if (!is_callable($adapter)) ct_fail(503,'رابط مکاتبات در دسترس نیست');
    return $adapter;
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

function ct_letter_search($input)
{
    $by = ct_enum($input['by'] ?? null,['registry_number','incoming_number','subject']);
    $term = ct_text($input['term'] ?? null,150,true);
    $rows = ct_letter_request('search',['by'=>$by,'term'=>$term,'limit'=>25]);
    if (!is_array($rows)) ct_fail(503,'پاسخ جست‌وجوی مکاتبات معتبر نیست');
    $items = [];
    foreach (array_slice($rows,0,25) as $row) {
        if (!is_array($row)) ct_fail(503,'پاسخ جست‌وجوی مکاتبات معتبر نیست');
        $item = ct_letter_metadata($row)+['id'=>ct_letter_id($row['id'] ?? null)];
        $items[$item['id']] = $item;
    }
    return ['items'=>array_values($items)];
}

function ct_letter_metadata($row)
{
    $item = [];
    foreach (['registry_number'=>100,'incoming_number'=>100,'subject'=>250,'date'=>32] as $field=>$max) {
        $item[$field] = is_string($row[$field] ?? null) ? mb_substr($row[$field],0,$max) : '';
    }
    return $item;
}

function ct_letter_resolve($letter,$allowMissing=false)
{
    $row = ct_letter_request('resolve',['id'=>$letter]);
    if ($row === null && $allowMissing) return null;
    if ($row === null) ct_fail(404,'نامه برای این کاربر قابل نمایش نیست');
    $path = is_array($row) ? ($row['path'] ?? null) : null;
    if (!is_string($path) || substr($path,0,1)!=='/' || substr($path,0,2)==='//'
        || preg_match('~[\\\\\x00-\x20\x7F]~',rawurldecode($path))
        || substr(rawurldecode($path),0,2)==='//') ct_fail(503,'مسیر نمایش نامه معتبر نیست');
    return ['path'=>$path]+ct_letter_metadata($row);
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
        unset($row['path']);
        $rows[] = ['id'=>$link['id']]+$row;
    }
    $page['items']=$rows;
    return $page;
}

function ct_letter_available($letter)
{
    if (!getenv('EMCORE_CONTRACTS_AUTOMATION_ADAPTER')) return false;
    try {
        return ct_letter_resolve($letter,true)!==null;
    } catch (EmcoreHttpException $e) {
        // A disconnected source must still leave local evidence and dates readable.
        return false;
    }
}

function ct_letter_open($id,$input)
{
    if (!empty($input['event_id'])) {
        $event = ct_one('SELECT e.automation_letter_id FROM emcore_contract_statement_events e
            JOIN emcore_contract_statements s ON s.id=e.statement_id
            WHERE s.contract_id=? AND s.id=? AND e.id=?',
            [$id,ct_id($input['statement_id'] ?? null),ct_id($input['event_id'])]);
        $letter = $event['automation_letter_id'] ?? null;
    } else {
        $link = ct_one('SELECT automation_letter_id FROM emcore_contract_letters WHERE id=? AND contract_id=? AND removed_at IS NULL',
            [ct_id($input['id'] ?? null),$id]);
        $letter = $link['automation_letter_id'] ?? null;
    }
    if ($letter === null) ct_fail(404,'نامه برای این کاربر قابل نمایش نیست');
    return ct_letter_resolve((string)$letter);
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
