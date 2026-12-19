<?php
require_once __DIR__.'/_contracts_domain.php';
require_once __DIR__.'/_procurement_workflow.php';

function emcore_cp_schema_ready()
{
    static $ready;
    if ($ready === null) $ready = (bool)ct_one("SELECT 1 FROM information_schema.TABLES
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='emcore_contract_procurement_links'");
    return $ready;
}

function emcore_cp_available()
{
    if (!emcore_cp_schema_ready()) return false;
    foreach (['contracts','procurement_notices'] as $module) {
        if (!emcore_module_permissions($module)['can_read'] || !ct_one('SELECT 1 FROM emcore_modules WHERE module_key=? AND is_active=1',[$module])) return false;
    }
    if (emcore_pw_enabled() && !emcore_procurement_role(ct_actor(),emcore_pw_settings())) return false;
    return true;
}

function emcore_cp_contract_has_links($id)
{
    return emcore_cp_schema_ready() && ct_one("SELECT 1 FROM emcore_contract_procurement_links l JOIN emcore_procurement_notices p ON p.id=l.procurement_id
        WHERE l.contract_id=? AND l.unlinked_at IS NULL AND p.deleted_at IS NULL AND p.notice_type='tender' LIMIT 1",[$id]);
}

function emcore_cp_record($kind,$id,$lock=false)
{
    if ($kind==='contract') {
        $row=ct_one('SELECT id FROM emcore_contracts WHERE id=? AND deleted_at IS NULL AND merged_into IS NULL'.($lock?' FOR UPDATE':''),[$id]);
    } else {
        $scope=emcore_pw_scope();
        $row=ct_one("SELECT p.id FROM emcore_procurement_notices p WHERE p.id=:id AND p.deleted_at IS NULL AND p.notice_type='tender' AND {$scope['sql']}".($lock?' FOR UPDATE':''),$scope['params']+[':id'=>$id]);
    }
    if (!$row) ct_fail(404,'پرونده یافت نشد یا قابل دسترسی نیست');
}

function emcore_cp_target_kind($kind) { return $kind==='contract'?'procurement':'contract'; }

function emcore_cp_rows($kind,$id,$input,$linkedOnly=false)
{
    $limit=ct_range($input['limit'] ?? 25,1,100);
    $offset=ct_range($input['offset'] ?? 0,0,10000000);
    $term=ct_text($input['search'] ?? null,150);
    $params=[':source'=>$id];
    if ($kind==='contract') {
        $scope=emcore_pw_scope();
        $select="p.id,p.title,p.reference_number AS number,p.contracting_authority AS organization,
            p.supplier_name AS company,p.participation_status AS status,p.registered_on_fa AS date,
            p.response_deadline_fa AS deadline,p.responsible_unit AS unit_name,p.source_name AS source_name";
        $from="emcore_procurement_notices p LEFT JOIN emcore_contract_procurement_links l ON l.procurement_id=p.id AND l.contract_id=:source AND l.unlinked_at IS NULL";
        $where="p.deleted_at IS NULL AND p.notice_type='tender' AND {$scope['sql']}";
        $params+=$scope['params'];
        $fields=['p.title','p.reference_number','p.contracting_authority','p.supplier_name','p.source_name'];
        $order='p.id DESC';
    } else {
        $select="c.id,c.title,COALESCE(NULLIF(c.official_number,''),CONCAT('CTR-',LPAD(c.id,GREATEST(8,CHAR_LENGTH(c.id)),'0'))) AS number,
            (SELECT GROUP_CONCAT(DISTINCT party.name ORDER BY party.name SEPARATOR '، ') FROM emcore_contract_parties party WHERE party.contract_id=c.id AND party.side='other') AS organization,
            (SELECT GROUP_CONCAT(DISTINCT party.name ORDER BY party.name SEPARATOR '، ') FROM emcore_contract_parties party WHERE party.contract_id=c.id AND party.side='ours') AS company,
            c.legal_status AS status,c.signed_fa AS date,c.ends_fa AS deadline,c.unit_name,c.contract_type";
        $from='emcore_contracts c LEFT JOIN emcore_contract_procurement_links l ON l.contract_id=c.id AND l.procurement_id=:source AND l.unlinked_at IS NULL';
        $where='c.deleted_at IS NULL AND c.merged_into IS NULL';
        $fields=['c.title','c.official_number',"CONCAT('CTR-',LPAD(c.id,GREATEST(8,CHAR_LENGTH(c.id)),'0'))"];
        $order='c.id DESC';
    }
    if ($linkedOnly) $where.=' AND l.contract_id IS NOT NULL';
    if ($term!==null) {
        // Match both Latin and Persian/Arabic digits in stored identifiers.
        $latin=emcore_mh_digits($term);
        $variants=array_unique([$term,$latin,strtr($latin,array_combine(str_split('0123456789'),preg_split('//u','۰۱۲۳۴۵۶۷۸۹',-1,PREG_SPLIT_NO_EMPTY))),strtr($latin,array_combine(str_split('0123456789'),preg_split('//u','٠١٢٣٤٥٦٧٨٩',-1,PREG_SPLIT_NO_EMPTY)))]);
        $matches=[];
        foreach ($variants as $variant) {
            $like='%'.strtr($variant,['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
            foreach ($fields as $field) {
                $key=':q'.count($params); $params[$key]=$like;
                $matches[]="$field LIKE $key ESCAPE '!'";
            }
            if ($kind==='procurement') {
                $key=':q'.count($params); $params[$key]=$like;
                $matches[]="EXISTS (SELECT 1 FROM emcore_contract_parties party WHERE party.contract_id=c.id AND party.name LIKE $key ESCAPE '!')";
            }
        }
        $where.=' AND ('.implode(' OR ',$matches).')';
    }
    $rows=ct_all("SELECT $select, (l.contract_id IS NOT NULL) AS linked FROM $from WHERE $where ORDER BY $order LIMIT ".($limit+1).' OFFSET '.$offset,$params);
    $more=count($rows)>$limit;
    if ($more) array_pop($rows);
    return ['rows'=>ct_public($rows),'offset'=>$offset,'more'=>$more];
}

function emcore_cp_dispatch($kind,$action,$id,$input)
{
    if (!emcore_cp_schema_ready()) ct_fail(503,'مهاجرت ۰۳۵ پیوند مناقصات و قراردادها را اجرا کنید');
    if (!emcore_cp_available()) ct_fail(403,'برای پیوند به دسترسی مشاهدهٔ هر دو ماژول نیاز است');
    emcore_cp_record($kind,$id);
    if ($action==='linked_list' || $action==='link_candidates') return emcore_cp_rows($kind,$id,$input,$action==='linked_list');
    $module=$kind==='contract'?'contracts':'procurement_notices';
    emcore_require_permission($module,'update');
    emcore_require_csrf();
    $targetKind=emcore_cp_target_kind($kind);
    $targets=$input['target_ids'] ?? null;
    if (is_string($targets)) $targets=ct_decode($targets);
    if (!is_array($targets) || !$targets || count($targets)>100 || array_keys($targets)!==range(0,count($targets)-1)) ct_fail(422,'حداکثر ۱۰۰ پرونده را انتخاب کنید');
    $targets=array_values(array_unique(array_map('ct_id',$targets)));
    sort($targets,SORT_NUMERIC);
    foreach ($targets as $target) emcore_cp_record($targetKind,$target);
    $request=$input['request_id'] ?? null;
    if ($request===null) ct_fail(422,'شناسهٔ درخواست الزامی است');
    $enabled=$action==='link_add';
    [$result]=ct_mutate('cp_'.$kind.'_'.$action,$request,['id'=>$id,'targets'=>$targets],null,
        static function () use ($kind,$targetKind,$id,$targets,$enabled) {
            // Every writer locks contracts before procurements, then the relationship.
            foreach ($kind==='contract'?[$id]:$targets as $contract) emcore_cp_record('contract',$contract,true);
            foreach ($kind==='procurement'?[$id]:$targets as $procurement) emcore_cp_record('procurement',$procurement,true);
            $changed=0;
            foreach ($targets as $target) {
                $contract=$kind==='contract'?$id:$target;
                $procurement=$kind==='procurement'?$id:$target;
                $before=ct_one('SELECT * FROM emcore_contract_procurement_links WHERE contract_id=? AND procurement_id=? FOR UPDATE',[$contract,$procurement]);
                $active=$before && !$before['unlinked_at'];
                if ($active===$enabled) continue;
                if ($enabled) {
                    ct_query('INSERT INTO emcore_contract_procurement_links (contract_id,procurement_id,linked_by,linked_at) VALUES (?,?,?,UTC_TIMESTAMP())
                        ON DUPLICATE KEY UPDATE linked_by=VALUES(linked_by),linked_at=VALUES(linked_at),unlinked_by=NULL,unlinked_at=NULL',[$contract,$procurement,ct_actor()]);
                } else {
                    ct_query('UPDATE emcore_contract_procurement_links SET unlinked_by=?,unlinked_at=UTC_TIMESTAMP() WHERE contract_id=? AND procurement_id=?',[ct_actor(),$contract,$procurement]);
                }
                $after=ct_one('SELECT * FROM emcore_contract_procurement_links WHERE contract_id=? AND procurement_id=?',[$contract,$procurement]);
                $operation=$enabled?'procurement_link_add':'procurement_link_remove';
                ct_audit('procurement_link',$procurement,$before?:null,$after,$contract,$operation,'update');
                emcore_audit('procurement_notices','update','procurement_contract_link',$procurement,$before?:null,$after,['contract_id'=>(string)$contract,'operation'=>$operation]);
                $changed++;
            }
            return ['changed'=>$changed];
        });
    return $result;
}
