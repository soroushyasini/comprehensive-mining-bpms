<?php

function ct_project_schema()
{
    $row = ct_one("SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
        AND TABLE_NAME IN ('emcore_contract_parents','emcore_contract_statements','emcore_contract_statement_events','emcore_contract_letters')");
    if ((int)$row['n'] !== 4) ct_fail(503,'مهاجرت ۰۳۰ بایگانی قراردادها را اجرا کنید.');
}

function ct_project_link_exists($id,$column,$locked=false)
{
    $key = $column === 'child' ? 'child_id' : 'parent_id';
    return ct_one("SELECT child_id,parent_id FROM emcore_contract_parents WHERE $key=? LIMIT 1".($locked?' FOR UPDATE':''),[$id]);
}

function ct_project_set_parent($input,$child)
{
    $childId = $child['id'];
    ct_version($child,$input['lock_version'] ?? null);
    $parentId = ct_id($input['parent_id'] ?? null,true);
    $before = ct_project_link_exists($childId,'child',true) ?: null;
    if ((string)($before['parent_id'] ?? '') === (string)$parentId) return ct_contract_view($child);
    if ($parentId !== null) {
        if ((string)$parentId === (string)$childId) ct_fail(422,'پرونده نمی‌تواند مادر خودش باشد');
        $parent = ct_row('contracts',$parentId,null,true);
        if ($parent['merged_into'] || ct_project_link_exists($parentId,'child',true) || ct_project_link_exists($childId,'parent',true)) {
            ct_fail(409,'در این بایگانی قرارداد مادر و فرزند در دو سطح ثبت می‌شوند');
        }
        ct_query('INSERT INTO emcore_contract_parents(child_id,parent_id) VALUES(?,?)
            ON DUPLICATE KEY UPDATE parent_id=VALUES(parent_id)',[$childId,$parentId]);
    } else {
        ct_query('DELETE FROM emcore_contract_parents WHERE child_id=?',[$childId]);
    }
    $after = $parentId === null ? null : ['child_id'=>$childId,'parent_id'=>$parentId];
    ct_audit('parents',$childId,$before,$after,$childId,'relationship_set',$before?'update':'create');
    return ct_contract_view(ct_change('contracts',$child,[],$childId,'relationship_set'));
}

function ct_project_context($id)
{
    $parent = ct_one("SELECT m.id,m.title,m.official_number FROM emcore_contract_parents r
        JOIN emcore_contracts m ON m.id=r.parent_id WHERE r.child_id=?",[$id]);
    $child = ct_project_link_exists($id,'parent');
    return ['parent'=>$parent ?: null,'has_children'=>(bool)$child];
}

function ct_project_candidates($id,$input)
{
    $scope = ct_project_context($id);
    if ($scope['has_children']) return ['items'=>[]];
    $search = ct_text($input['search'] ?? null,150,true);
    $term = '%'.$search.'%';
    $code = preg_match('/^(?:CTR-)?([0-9]{1,19})$/iD',emcore_mh_digits($search),$match) ? ltrim($match[1],'0') : '';
    $items = ct_all("SELECT c.id,c.title,c.official_number FROM emcore_contracts c
        WHERE c.id<>? AND c.deleted_at IS NULL AND c.merged_into IS NULL
        AND NOT EXISTS(SELECT 1 FROM emcore_contract_parents p WHERE p.child_id=c.id)
        AND (c.title LIKE ? OR c.official_number LIKE ? OR c.id=?)
        ORDER BY c.id DESC LIMIT 25",[$id,$term,$term,$code ?: '0']);
    return ['items'=>$items];
}

function ct_project_children($id,$input)
{
    [$limit,$offset] = ct_page($input);
    return ct_project_page("SELECT c.id,c.title,c.official_number,c.ends_fa,
        (SELECT p.name FROM emcore_contract_parties p WHERE p.contract_id=c.id AND p.side='other' ORDER BY p.id LIMIT 1) AS contractor
        FROM emcore_contract_parents r JOIN emcore_contracts c ON c.id=r.child_id
        WHERE r.parent_id=? ORDER BY c.id",[$id],$limit,$offset);
}

function ct_project_page($sql,$args,$limit,$offset)
{
    $items = ct_all($sql.' LIMIT '.($limit+1).' OFFSET '.$offset,$args);
    return ['items'=>array_slice($items,0,$limit),'more'=>count($items)>$limit];
}

function ct_statement_list($id,$input,$children=false)
{
    [$limit,$offset] = ct_page($input);
    if (!$children) return ct_project_page('SELECT id,contract_id,number,title,period_from_fa,period_to_fa,amount,currency
        FROM emcore_contract_statements WHERE contract_id=? ORDER BY id DESC',[$id],$limit,$offset);
    return ct_project_page("SELECT s.id,s.contract_id,s.number,s.title,s.period_from_fa,s.period_to_fa,s.amount,s.currency,
        c.title AS contract_title,
        (SELECT p.name FROM emcore_contract_parties p WHERE p.contract_id=c.id AND p.side='other' ORDER BY p.id LIMIT 1) AS contractor
        FROM emcore_contract_parents r JOIN emcore_contracts c ON c.id=r.child_id
        JOIN emcore_contract_statements s ON s.contract_id=c.id WHERE r.parent_id=?
        ORDER BY r.child_id,s.id DESC",[$id],$limit,$offset);
}

function ct_statement_for_case($input,$id,$locked=false)
{
    return ct_row('statements',ct_id($input['statement_id'] ?? null),$id,$locked);
}

function ct_statement_write($action,$input,$id)
{
    $before = $action==='statement_update' ? ct_statement_for_case($input,$id,true) : null;
    if ($before) ct_version($before,$input['lock_version'] ?? null);
    $input += $before ?: [];
    $number = ct_text($input['number'] ?? null,100,true);
    $key = emcore_mh_digits(mb_strtolower($number));
    $key = preg_replace('/[\s\x{200C}]+/u',' ',strtr($key,['ي'=>'ی','ك'=>'ک']));
    $values = ['number'=>$number,'number_key'=>$key,'title'=>ct_text($input['title'] ?? null,250)];
    foreach (['period_from','period_to'] as $field) {
        [$values[$field.'_fa'],$values[$field.'_on']] = ct_date($input[$field.'_fa'] ?? null);
    }
    if ($values['period_from_on'] && $values['period_to_on'] && $values['period_from_on']>$values['period_to_on']) {
        ct_fail(422,'پایان بازهٔ صورت‌وضعیت پس از آغاز یا برابر با آن باشد');
    }
    $values += ct_money($input);
    $row = $before ? ct_change('statements',$before,$values,$id,$action)
        : ct_create_record('statements',$values+['contract_id'=>$id],$id);
    unset($row['number_key']);
    return $row;
}

function ct_statement_event_create($input,$contract,$file,&$stored)
{
    $id = $contract['id'];
    $statement = ct_statement_for_case($input,$id,true);
    $kind = ct_enum($input['kind'] ?? null,['submission','revision','supervisor','employer','note']);
    $decision = in_array($kind,['supervisor','employer'],true);
    $outcome = $decision ? ct_enum($input['outcome'] ?? null,['approved','returned','rejected','recorded']) : null;
    [$fa,$on] = ct_date($input['happened_fa'] ?? null,true,true);
    $notes = ct_text($input['notes'] ?? null,5000,$kind==='note' || $outcome==='recorded');
    $version = ct_id($input['version_id'] ?? null,true);
    if ($version !== null && $file) ct_fail(422,'یک نسخهٔ موجود یا یک فایل تازه انتخاب کنید');
    if ($version !== null) ct_version_in_contract($version,$id);
    $letter = ct_letter_id($input['letter_id'] ?? null,true);
    if ($letter !== null) ct_letter_resolve($letter);
    if ($file) $version = ct_archive_upload(['role_code'=>'correspondence'],$contract,$file,$stored)['version']['id'];
    $values = ['statement_id'=>$statement['id'],'kind'=>$kind,'outcome'=>$outcome,'happened_fa'=>$fa,
        'happened_on'=>$on,'notes'=>$notes,'version_id'=>$version,'created_by'=>ct_actor(),'created_at'=>ct_now()];
    $eventId = ct_insert('statement_events',$values+['automation_letter_id'=>$letter]);
    ct_audit('statement_events',$eventId,null,$values,$id,'statement_event_create');
    return ['id'=>$eventId];
}

function ct_statement_events($id,$statement,$input)
{
    [$limit,$offset] = ct_page($input);
    $page = ct_project_page('SELECT e.id,e.statement_id,e.kind,e.outcome,e.happened_fa,e.happened_on,e.notes,
        e.created_by,e.created_at,e.version_id,e.automation_letter_id,
        v.document_id,v.original_filename
        FROM emcore_contract_statement_events e
        LEFT JOIN emcore_contract_versions v ON v.id=e.version_id
        LEFT JOIN emcore_contract_documents d ON d.id=v.document_id
        WHERE e.statement_id=? AND (v.id IS NULL OR d.contract_id=?)
        ORDER BY e.happened_on DESC,e.id DESC',[$statement,$id],$limit,$offset);
    foreach ($page['items'] as &$event) {
        $letter = $event['automation_letter_id'];
        unset($event['automation_letter_id']);
        $event['has_letter'] = $letter !== null && ct_letter_available((string)$letter);
    }
    unset($event);
    return $page;
}

function ct_statement_get($id,$input)
{
    $row = ct_statement_for_case($input,$id);
    unset($row['number_key']);
    return ['statement'=>$row,'events'=>ct_statement_events($id,$row['id'],$input)];
}

function ct_project_export($id)
{
    $statements = ct_all('SELECT id,contract_id,number,title,period_from_fa,period_from_on,period_to_fa,period_to_on,
        amount,currency,created_by,updated_by,created_at,updated_at FROM emcore_contract_statements WHERE contract_id=? ORDER BY id',[$id]);
    $events = ct_all('SELECT e.id,e.statement_id,e.kind,e.outcome,e.happened_fa,e.happened_on,e.notes,
        e.version_id,e.created_at,e.created_by
        FROM emcore_contract_statement_events e JOIN emcore_contract_statements s ON s.id=e.statement_id
        WHERE s.contract_id=? ORDER BY e.statement_id,e.happened_on,e.id',[$id]);
    $summary = ct_project_context($id);
    $summary['children'] = ct_all('SELECT c.id,c.title,c.official_number
        FROM emcore_contract_parents p JOIN emcore_contracts c ON c.id=p.child_id WHERE p.parent_id=? ORDER BY c.id',[$id]);
    return ['relationships'=>$summary,'statements'=>$statements,'statement_events'=>$events];
}
