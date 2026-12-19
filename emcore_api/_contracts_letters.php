<?php
require_once __DIR__.'/_contracts_automation.php';

function ct_letter_enabled()
{
    return emcore_correspondence_enabled();
}

function ct_letter_id($value, $optional = false)
{
    return emcore_correspondence_id($value, $optional);
}

function ct_letter_registries($input)
{
    return emcore_correspondence_registries(ct_actor(), $input);
}

function ct_letter_search($input)
{
    return emcore_correspondence_search(ct_actor(), $input);
}

function ct_letter_resolve($letter, $allowMissing = false)
{
    return emcore_correspondence_resolve(ct_actor(), $letter, $allowMissing);
}

// Read scope: the caller has already checked the contract and its read permission.
function ct_linked_letter_resolve($id,$letter)
{
    $linked = ct_one('SELECT 1 AS linked WHERE
        EXISTS (SELECT 1 FROM emcore_contract_letters
            WHERE contract_id=? AND automation_letter_id=? AND removed_at IS NULL)
        OR EXISTS (SELECT 1 FROM emcore_contract_documents d
            JOIN emcore_contract_document_info i ON i.document_id=d.id
            WHERE d.contract_id=? AND i.automation_letter_id=?)
        OR EXISTS (SELECT 1 FROM emcore_contract_statements s
            JOIN emcore_contract_statement_events e ON e.statement_id=s.id
            WHERE s.contract_id=? AND e.automation_letter_id=?)',[$id,$letter,$id,$letter,$id,$letter]);
    if (!$linked) return null;
    return emcore_correspondence_resolve(ct_actor(),$letter,true,true);
}

function ct_letter_list($id,$input)
{
    [$limit,$offset] = ct_page($input);
    $page = ct_project_page('SELECT id,automation_letter_id FROM emcore_contract_letters WHERE contract_id=? AND removed_at IS NULL
        ORDER BY id DESC',[$id],$limit,$offset);
    $rows = [];
    foreach ($page['items'] as $link) {
        $row = ct_linked_letter_resolve($id,(string)$link['automation_letter_id']);
        if (!$row) continue;
        $rows[] = ['id'=>$link['id']]+$row;
    }
    $page['items']=$rows;
    return $page;
}

function ct_letter_reference($id,$letter)
{
    if ($letter===null || !ct_letter_enabled()) return null;
    try {
        return ct_linked_letter_resolve($id,(string)$letter);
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
