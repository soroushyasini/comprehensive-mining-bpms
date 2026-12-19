<?php

function ct_library_schema()
{
    if (!ct_one("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='emcore_contract_document_info'")) {
        ct_fail(503,'مهاجرت ۰۳۴ مدارک قرارداد را اجرا کنید.');
    }
}

function ct_document_roles()
{
    return ['main','draft','amendment','report','minutes','correspondence','guarantee','payment','attachment','identity','reference','other'];
}

function ct_document_date($doc)
{
    if ($doc['document_date_fa']) return $doc['document_date_fa'];
    if ($doc['role_code']!=='report') return null;
    foreach ([$doc['original_filename'],$doc['title']] as $source) {
        $source=emcore_mh_digits((string)$source);
        preg_match_all('~(?<![0-9])(1[34][0-9]{2})[-/_.]([0-9]{1,2})[-/_.]([0-9]{1,2})(?![0-9])~', $source,$dates,PREG_SET_ORDER);
        $valid=[];
        foreach ($dates as $date) {
            try {
                [$fa]=ct_date(sprintf('%04d/%02d/%02d',$date[1],$date[2],$date[3]));
                $valid[$fa]=true;
            } catch (EmcoreHttpException $ignored) {}
        }
        if (count($valid)>1) return null;
        if ($valid) return array_key_first($valid);
    }
    return null;
}

function ct_library_search_key($text)
{
    $text=mb_strtolower(strtr(emcore_mh_digits((string)$text),['ي'=>'ی','ى'=>'ی','ك'=>'ک']));
    $text=preg_replace('/[^\p{L}\p{N}]+/u',' ',$text);
    return trim(preg_replace_callback('/\b(1[34]\d{2}) (\d{1,2})(?: (\d{1,2}))?\b/',
        static function ($match) {
            return sprintf('%s/%02d',$match[1],$match[2]).(isset($match[3]) ? sprintf('/%02d',$match[3]) : '');
        },$text));
}

function ct_document_library($id,$input)
{
    [$limit,$offset]=ct_page($input+['limit'=>8]);
    $roles=ct_document_roles();
    $role=ct_text($input['role_code'] ?? null,32);
    if ($role!==null) ct_enum($role,$roles);
    $group=ct_text($input['group'] ?? null,32);
    if ($group!==null) ct_enum($group,$roles);
    $query=ct_library_search_key(ct_text($input['search'] ?? null,250));
    $terms=$query==='' ? [] : explode(' ',$query);
    $docs=ct_all("SELECT d.id,d.title,d.role_code,d.signature_status,d.lock_version,
        v.id AS display_version_id,v.original_filename,v.mime_type,i.document_date_fa,i.automation_letter_id
        FROM emcore_contract_documents d
        LEFT JOIN emcore_contract_versions v ON v.id=d.current_version_id AND v.document_id=d.id AND v.deleted_at IS NULL
        LEFT JOIN emcore_contract_document_info i ON i.document_id=d.id
        WHERE d.contract_id=? ORDER BY d.id DESC",[$id]);
    $groups=[];
    foreach ($docs as $doc) {
        if ($role && $role!==$doc['role_code']) continue;
        $doc['effective_date_fa']=ct_document_date($doc);
        $haystack=ct_library_search_key(implode(' ',[$doc['title'],$doc['original_filename'],$doc['effective_date_fa']]));
        foreach ($terms as $term) if (strpos($haystack,$term)===false) continue 2;
        $groups[$doc['role_code']][]=$doc;
    }
    $output=[];
    foreach ($roles as $key) {
        if (empty($groups[$key]) || $group && $key!==$group) continue;
        $items=$groups[$key];
        usort($items,static function ($a,$b) { return strcmp($b['effective_date_fa'] ?? '',$a['effective_date_fa'] ?? ''); });
        $items=array_slice($items,$offset,$limit);
        $marks=implode(',',array_fill(0,count($items),'?'));
        $counts=$items ? array_column(ct_all("SELECT document_id,COUNT(*) AS n FROM emcore_contract_versions
            WHERE deleted_at IS NULL AND document_id IN ($marks) GROUP BY document_id",array_column($items,'id')),'n','document_id') : [];
        foreach ($items as &$doc) {
            $doc['version_count']=(int)($counts[$doc['id']] ?? 0);
            $doc['letter']=null;
            if ($doc['automation_letter_id']!==null && ct_letter_enabled()) {
                try {
                    $reference=ct_linked_letter_resolve($id,(string)$doc['automation_letter_id']);
                    if ($reference) $doc['letter']=['id'=>(string)$doc['automation_letter_id']]+$reference;
                } catch (EmcoreHttpException $ignored) {}
            }
            unset($doc['automation_letter_id']);
        }
        unset($doc);
        $output[]=['role_code'=>$key,'total'=>count($groups[$key]),'items'=>$items,'more'=>$offset+$limit<count($groups[$key])];
    }
    return ['total'=>count($docs),'matched'=>array_sum(array_map('count',$groups)),'groups'=>$output];
}

function ct_document_save_date($doc,$contractId,$value)
{
    [$date]=ct_date($value);
    $old=ct_one('SELECT document_date_fa FROM emcore_contract_document_info WHERE document_id=?',[$doc['id']]);
    if (($old['document_date_fa'] ?? null)===$date) return;
    ct_query('INSERT INTO emcore_contract_document_info (document_id,document_date_fa) VALUES (?,?)
        ON DUPLICATE KEY UPDATE document_date_fa=?',[$doc['id'],$date,$date]);
    ct_audit('documents',$doc['id'],['document_date_fa'=>$old['document_date_fa'] ?? null],
        ['document_date_fa'=>$date],$contractId,'document_date','update');
}

function ct_document_letter_write($id,$input)
{
    $doc=ct_row('documents',ct_id($input['document_id'] ?? null),$id,true);
    ct_version($doc,$input['lock_version'] ?? null);
    $previous=ct_one('SELECT automation_letter_id FROM emcore_contract_document_info WHERE document_id=?',[$doc['id']]);
    $previousId=isset($previous['automation_letter_id']) ? (string)$previous['automation_letter_id'] : null;
    $letterId=ct_letter_id($input['letter_id'] ?? null,true);
    if ($previousId!==null) ct_letter_resolve($previousId);
    if ($letterId!==null) ct_letter_resolve($letterId);
    if ($previousId===$letterId) return ['lock_version'=>$doc['lock_version']];
    $reason=$letterId===null ? ct_text($input['reason'] ?? null,500,true) : null;
    ct_query('INSERT INTO emcore_contract_document_info (document_id,automation_letter_id) VALUES (?,?)
        ON DUPLICATE KEY UPDATE automation_letter_id=?',[$doc['id'],$letterId,$letterId]);
    $version=(int)$doc['lock_version']+1;
    ct_patch('documents',$doc['id'],['lock_version'=>$version,'updated_by'=>ct_actor(),'updated_at'=>ct_now()]);
    $operation=$letterId===null ? 'document_letter_remove' : ($previousId===null ? 'document_letter_add' : 'document_letter_replace');
    ct_audit('documents',$doc['id'],['has_letter'=>$previousId!==null],
        ['has_letter'=>$letterId!==null,'reason'=>$reason],$id,$operation,'update');
    return ['lock_version'=>$version];
}

function ct_letter_library($id,$input)
{
    [$limit,$offset]=ct_page($input);
    $filter=ct_letter_id($input['letter_id'] ?? null,true);
    $direct=ct_all('SELECT id,automation_letter_id FROM emcore_contract_letters WHERE contract_id=? AND removed_at IS NULL',[$id]);
    $docs=ct_all('SELECT d.id,d.title,d.role_code,i.document_date_fa,v.id AS display_version_id,v.mime_type,v.original_filename,
        i.automation_letter_id FROM emcore_contract_documents d JOIN emcore_contract_document_info i ON i.document_id=d.id
        LEFT JOIN emcore_contract_versions v ON v.id=d.current_version_id AND v.document_id=d.id AND v.deleted_at IS NULL
        WHERE d.contract_id=? AND i.automation_letter_id IS NOT NULL ORDER BY d.id DESC',[$id]);
    $links=[];
    foreach ($direct as $row) $links[$row['automation_letter_id']]=['id'=>$row['id'],'documents'=>[]];
    foreach ($docs as $doc) {
        $letterId=$doc['automation_letter_id'];
        if (!isset($links[$letterId])) $links[$letterId]=['id'=>null,'documents'=>[]];
        unset($doc['automation_letter_id']);
        $doc['effective_date_fa']=ct_document_date($doc);
        $links[$letterId]['documents'][]=$doc;
    }
    krsort($links,SORT_NATURAL);
    $items=[];
    foreach ($links as $letterId=>$link) {
        if ($filter!==null && $filter!==(string)$letterId) continue;
        $reference=ct_linked_letter_resolve($id,(string)$letterId);
        if ($reference) $items[]=$link+['letter_id'=>(string)$letterId]+$reference;
        if (count($items)>$offset+$limit) break;
    }
    return ['items'=>array_slice($items,$offset,$limit),'more'=>count($items)>$offset+$limit];
}
