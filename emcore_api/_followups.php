<?php
// All writes execute inside the caller's transaction. Serialize on the occurrence
// before reading the task, including concurrent parent/child transitions.
const FU_VERBS=['seen'=>'مشاهده کردم','start'=>'در حال پیگیری','later'=>'فردا یادآوری کن',
    'finish'=>'انجام شد','comment'=>'گفت‌وگو','transfer'=>'انتقال','collaborate'=>'درخواست همکاری',
    'approve'=>'تأیید نتیجه','return'=>'برگشت برای اصلاح','child'=>'پایان همکاری','assign'=>'واگذاری',
    'file'=>'ثبت سند','replace'=>'جایگزینی مسئول','lost'=>'قطع دسترسی مسئول'];
const FU_STATES=['open'=>'باز','review'=>'منتظر تأیید','done'=>'انجام شده','closed'=>'بسته شده'];
function fu_name($uid) {
    return nt_query("SELECT TRIM(CONCAT_WS(' ',USR_FIRSTNAME,USR_LASTNAME)) FROM USERS WHERE USR_UID=?",$uid)->fetchColumn()?:'کاربر سازمان';
}
function fu_event($task,$uid,$verb,$note='',$channel='system',$key=null,$hash=null,$file=[]) {
    nt_query("INSERT INTO emcore_followup_events(task_id,actor,verb,note,channel,round_no,before_state,after_state,stamp,request_key,fingerprint,level,ext,attachment)
        VALUES(?,?,?,?,?,?,?,?,UTC_TIMESTAMP(6),?,?,?,?,?)",$task['id'],$uid,$verb,$note,$channel,$task['round_no'],$task['state'],
        $task['next']??$task['state'],$key,$hash,$file['level']??null,$file['ext']??null,$file['bytes']??null);
}
function fu_queue($id,$uid,$reason,$date=null) {
    nt_query("INSERT INTO emcore_followup_jobs(task_id,usr_uid,reason,due_at,updated_at) VALUES(?,?,?,?,UTC_TIMESTAMP())",
        $id,$uid,$reason,$date??rm_utc(time()));
}
function fu_assign($id,$actor,$targets,$people,$notify) {
    foreach ($people as $who) {
        nt_query("INSERT INTO emcore_followup_people(task_id,usr_uid,grantor,targets) VALUES(?,?,?,?)",
            $id,$who,$actor,json_encode($targets));
        if ($notify) fu_queue($id,$who,'assign');
    }
}
function fu_create($oid,$owner,$r,$people,$parent=null) {
    nt_query('INSERT INTO emcore_followups(occurrence_id,parent_id,owner_uid,module_key,mode,review) VALUES(?,?,?,?,?,?)',
        $oid,$parent,$owner,$r['module'],$r['work'],(int)$r['review']);
    $id=emcore_db()->lastInsertId();
    fu_assign($id,$owner,$r['targets'],$people,$parent!==null);
    fu_event(['id'=>$id,'round_no'=>1,'state'=>'open'],$owner,'assign',implode('، ',array_map('fu_name',$people)));
    return $id;
}
function fu_task($id,$lock=false) {
    $suffix=$lock?' FOR UPDATE':'';
    $t=nt_query("SELECT f.*,o.title,o.due_at,o.closed_at,r.owner_uid AS creator,r.rule_json FROM emcore_followups f
        JOIN emcore_reminder_occurrences o ON o.id=f.occurrence_id JOIN emcore_reminders r ON r.id=o.reminder_id
        WHERE f.id=?".$suffix,$id)->fetch();
    rm_ok($t,'کار در دسترس نیست',403);
    if ($t['closed_at'] && $t['state']!=='done') $t['state']='closed';
    $t['people']=[];
    foreach (nt_query('SELECT * FROM emcore_followup_people WHERE task_id=?'.$suffix,$id)->fetchAll() as $p)
        $t['people'][$p['usr_uid']]=$p;
    return $t;
}
function fu_member($t,$uid) {
    $p=$t['people'][$uid]??null;
    if (!$p || $p['status']==='moved') return false;
    $targets=json_decode($p['targets'],true);
    if (isset($targets['op'])) {
        [$type,$id]=explode(':',$targets['target'],2);
        return in_array($uid,nt_recipients($p['grantor'],$t['module_key'],$type,$id,$targets['op']),true);
    }
    return in_array($uid,rm_people($p['grantor'],['module'=>$t['module_key'],'targets'=>$targets],0),true);
}
function fu_access($t,$uid) {
    return nt_active($uid) && rm_permission($uid,'reminders') && rm_allowed($t['creator'],json_decode($t['rule_json'],true))
        && ($uid===$t['owner_uid'] || fu_member($t,$uid));
}
function fu_targets($t,$uid,$op) {
    $col=$op==='transfer'?'can_transfer':'can_collaborate';
    $result=[];
    foreach(nt_query("SELECT target_type,target_id FROM emcore_notification_grants WHERE usr_uid=? AND module_key=? AND $col=1",$uid,$t['module_key'])->fetchAll() as $g) {
        $type=$g['target_type'];$id=$g['target_id'];
        $people=nt_recipients($uid,$t['module_key'],$type,$id,$op);
        if (!$people || in_array($uid,$people,true) || ($op==='transfer' && array_intersect(array_keys($t['people']),$people))) continue;
        $result[$type.':'.$id]=$type==='group'?nt_query('SELECT title FROM emcore_notification_groups WHERE id=?',$id)->fetchColumn():fu_name($id);
    }
    return $result;
}
function fu_check_access() {
    $ids=nt_query("SELECT f.id FROM emcore_followups f JOIN emcore_reminder_occurrences o ON o.id=f.occurrence_id
        WHERE f.state='open' AND o.closed_at IS NULL AND (f.check_at IS NULL OR f.check_at<=UTC_TIMESTAMP())
        ORDER BY f.check_at LIMIT 5 FOR UPDATE")->fetchAll(PDO::FETCH_COLUMN);
    foreach($ids as $id) {
        $t=fu_task($id,true);
        nt_query("UPDATE emcore_followups SET check_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 2 MINUTE) WHERE id=?",$id);
        foreach($t['people'] as $who=>$p) {
            if (in_array($p['status'],['moved','finished'],true)) continue;
            $lost=!fu_member($t,$who)||!nt_active($who)||!rm_permission($who,'reminders')||!rm_permission($who,'reminders','update');
            if ($lost===(bool)$p['lost']) continue;
            nt_query('UPDATE emcore_followup_people SET lost=? WHERE task_id=? AND usr_uid=?',(int)$lost,$id,$who);
            if ($lost) {
                fu_event($t,$who,'lost');
                fu_queue($id,$t['owner_uid'],'lost');
            }
        }
    }
}
function fu_options($t,$uid) {
    $out=[];
    if (!rm_permission($uid,'reminders','update') || !in_array($t['state'],['open','review'],true)) return [];
    $owner=$uid===$t['owner_uid'];
    if ($t['state']==='review' && $owner) $out=['approve'=>[],'return'=>[]];
    if ($t['state']==='open' && fu_member($t,$uid) && $t['people'][$uid]['status']!=='finished') {
        $out=['seen'=>[],'start'=>[],'later'=>[],'finish'=>[]];
        foreach (['transfer','collaborate'] as $op) {
            if ($op==='collaborate' && $t['parent_id']) continue;
            $choices=fu_targets($t,$uid,$op);
            if ($choices) $out[$op]=$choices;
        }
    }
    if ($owner && $t['state']==='open') {
        foreach($t['people'] as $who=>$p) {
            if (!in_array($p['status'],['moved','finished'],true) && (!fu_member($t,$who)||!nt_active($who)||!rm_permission($who,'reminders')||!rm_permission($who,'reminders','update'))) {
                foreach(fu_targets($t,$uid,'transfer') as $code=>$name)
                    $out['replace'][$who.'|'.$code]=fu_name($who).' ← '.$name;
            }
        }
    }
    $out['comment']=[];
    $out['file']=[];
    return $out;
}
function fu_file($p,$uid,$channel) {
    $level=$p['level']??'internal';
    rm_ok(in_array($level,['normal','internal','secret'],true));
    rm_ok($channel==='panel'||nt_file_allowed($uid,'upload',$level),'ارسال این سند در بله مجاز نیست',403);
    $bytes=base64_decode($p['attachment']??'',true);
    rm_ok($bytes && strlen($bytes)<=1048576,'حداکثر حجم سند یک مگابایت است');
    $mime=(new finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
    $ext=['application/pdf'=>'pdf','image/jpeg'=>'jpg','image/png'=>'png'][$mime]??null;
    rm_ok($ext && $ext===($p['ext']??''),'نوع سند معتبر نیست');
    if ($ext==='pdf') rm_ok(substr($bytes,0,5)==='%PDF-' && substr(rtrim($bytes),-5)==='%%EOF' && strpos($bytes,'/Root')!==false,'ساختار PDF معتبر نیست');
    else {
        $size=@getimagesizefromstring($bytes);
        rm_ok($size && $size['mime']===$mime && $size[0]*$size[1]<=20000000,'تصویر معتبر نیست');
    }
    return compact('level','ext','bytes');
}
function fu_download($t,$uid,$event,$channel) {
    rm_ok(fu_access($t,$uid),'دسترسی ندارید',403);
    $file=nt_query("SELECT level,ext,attachment FROM emcore_followup_events WHERE task_id=? AND id=? AND level IS NOT NULL",$t['id'],$event)->fetch();
    rm_ok($file && ($channel==='panel'||nt_file_allowed($uid,'receive',$file['level'])),'دریافت سند مجاز نیست',403);
    return ['ext'=>$file['ext'],'attachment'=>base64_encode($file['attachment'])];
}
function fu_act($uid,$p,$channel,$key) {
    $id=rm_num($p['id']??0,PHP_INT_MAX,1);
    $t=fu_task($id,true);
    $hash=hash('sha256',json_encode($p));
    $prior=nt_query('SELECT fingerprint FROM emcore_followup_events WHERE actor=? AND request_key=? FOR UPDATE',$uid,$key)->fetchColumn();
    if ($prior) {
        rm_ok(hash_equals($prior,$hash),'شناسه تکراری',409);
        return ['id'=>$id];
    }
    rm_ok(fu_access($t,$uid),'دسترسی ندارید',403);
    $verb=$p['verb']??'';
    $note=emcore_minutes_text($p['note']??'',1200,false)??'';
    $opts=fu_options($t,$uid);
    if ($t['rev']!=($p['rev']??null) || $t['state']==='done') {
        $last=nt_query("SELECT actor,stamp FROM emcore_followup_events WHERE task_id=? AND verb IN ('finish','approve') ORDER BY id DESC LIMIT 1",$id)->fetch();
        rm_ok(false,$last?'نتیجه قبلاً ثبت شده · '.fu_name($last['actor']).' · '.rm_local(strtotime($last['stamp'].' UTC'))->format('H:i:s'):'وضعیت تغییر کرده است. دوباره بررسی کنید.',409);
    }
    rm_ok(isset($opts[$verb]),'این اقدام در دسترس نیست',403);
    $target=$p['target']??'';
    if ($opts[$verb]) rm_ok(isset($opts[$verb][$target]),'مقصد مجاز نیست',403);
    $file=[];
    if ($verb==='file') $file=fu_file($p,$uid,$channel);
    else rm_ok(empty($p['attachment']));
    if (in_array($verb,['comment','return'],true)) rm_ok($note!=='','توضیح لازم است');
    $state=$t['state'];$round=$t['round_no'];$bump=0;
    $notify=[];
    if ($verb==='seen'||$verb==='start') {
        if ($verb==='start'||$t['people'][$uid]['status']==='assigned')
            nt_query('UPDATE emcore_followup_people SET status=? WHERE task_id=? AND usr_uid=?',$verb,$id,$uid);
    } elseif ($verb==='later') {
        nt_query("UPDATE emcore_followup_jobs SET state='cancelled' WHERE task_id=? AND usr_uid=? AND reason='later' AND state='pending'",$id,$uid);
        fu_queue($id,$uid,'later',rm_utc(rm_local(time())->modify('+1 day')->getTimestamp()));
    } elseif ($verb==='finish') {
        nt_query("UPDATE emcore_followup_people SET status='finished' WHERE task_id=? AND usr_uid=?",$id,$uid);
        nt_query("UPDATE emcore_followup_jobs SET state='cancelled' WHERE task_id=? AND usr_uid=? AND reason='later' AND state='pending'",$id,$uid);
        $remaining=nt_query("SELECT COUNT(*) FROM emcore_followup_people WHERE task_id=? AND status NOT IN ('finished','moved')",$id)->fetchColumn();
        if ($t['mode']==='any'||!$remaining) $state=$t['review']?'review':'done';
    } elseif ($verb==='approve') $state='done';
    elseif ($verb==='return') {
        $round++;$state='open';
        nt_query("UPDATE emcore_followup_people SET status='assigned' WHERE task_id=? AND status<>'moved'",$id);
    } elseif (in_array($verb,['transfer','replace','collaborate'],true)) {
        $from=$uid;$code=$target;
        if ($verb==='replace') [$from,$code]=explode('|',$target,2);
        [$type,$dest]=explode(':',$code,2);
        $op=$verb==='replace'?'transfer':$verb;
        $people=nt_recipients($uid,$t['module_key'],$type,$dest,$op);
        rm_ok($people,'مقصد نامعتبر است');
        $spec=['op'=>$op,'target'=>$code];
        if ($op==='transfer') {
            nt_query("UPDATE emcore_followup_people SET status='moved' WHERE task_id=? AND usr_uid=?",$id,$from);
            fu_assign($id,$uid,$spec,$people,true);$bump=1;
        } else {
            $child=fu_create($t['occurrence_id'],$uid,['module'=>$t['module_key'],'work'=>'any','review'=>false,'targets'=>$spec],$people,$id);
            $note='کار فرعی #'.$child.' '.$note;
        }
        $note=$opts[$verb][$target].' · '.$note;
    }
    if ($state!==$t['state']) {
        $bump=1;
        $notify=array_keys($t['people']);
        nt_query("UPDATE emcore_followup_jobs SET state='cancelled' WHERE task_id=? AND state='pending'",$id);
    }
    if (in_array($verb,['comment','file'],true)) $notify=array_keys($t['people']);
    if (!in_array($verb,['seen','start','later'],true)) $notify[]=$t['owner_uid'];
    if ($state==='done' && $t['parent_id']) {
        $parent=fu_task($t['parent_id'],true);
        fu_event($parent,$uid,'child','کار فرعی #'.$id);
        fu_queue($parent['id'],$parent['owner_uid'],'child');
    }
    if (!$t['parent_id'] && $state==='done') {
        nt_query("UPDATE emcore_reminder_occurrences SET closed_at=UTC_TIMESTAMP() WHERE id=?",$t['occurrence_id']);
        nt_query("UPDATE emcore_reminder_deliveries SET state='cancelled',updated_at=UTC_TIMESTAMP() WHERE occurrence_id=? AND state='pending'",$t['occurrence_id']);
    }
    nt_query("UPDATE emcore_followups SET state=?,round_no=?,rev=rev+? WHERE id=?",$state,$round,$bump,$id);
    $t['next']=$state;
    fu_event($t,$uid,$verb,$note,$channel,$key,$hash,$file);
    foreach(array_unique($notify) as $who) if ($who!==$uid) fu_queue($id,$who,$verb);
    return ['id'=>$id];
}
function fu_view($t,$uid,$channel='panel') {
    rm_ok(fu_access($t,$uid),'دسترسی ندارید',403);
    $events=nt_query("SELECT e.id,e.actor,e.verb,e.stamp,e.round_no,e.channel,e.note,e.level,e.after_state,
        CONCAT_WS(' ',u.USR_FIRSTNAME,u.USR_LASTNAME) AS person FROM emcore_followup_events e
        LEFT JOIN USERS u ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=e.actor
        WHERE task_id=? ORDER BY e.id DESC",$t['id'])->fetchAll();
    foreach($events as &$e) {
        unset($e['actor']);
        $e['label']=FU_VERBS[$e['verb']];
        $e['download']=$e['level'] && ($channel==='panel'||nt_file_allowed($uid,'receive',$e['level']));
    }
    $options=fu_options($t,$uid);
    $people=[];
    foreach ($t['people'] as $who=>$person) {
        $status=$person['status'];
        if ($status!=='moved' && (!fu_member($t,$who)||!rm_permission($who,'reminders','update'))) $status='lost';
        $people[]=['name'=>fu_name($who),'status'=>$status];
    }
    return ['id'=>$t['id'],'rev'=>$t['rev'],'title'=>$t['title'],'owner'=>fu_name($t['owner_uid']),
        'state'=>FU_STATES[$t['state']],'mode'=>$t['mode'],'people'=>$people,'events'=>$events,
        'options'=>$options,'labels'=>FU_VERBS,'parent'=>$t['parent_id']];
}
function fu_list($uid,$before) {
    $ids=nt_query("SELECT f.id FROM emcore_followups f LEFT JOIN emcore_followup_people p ON p.task_id=f.id AND p.usr_uid=?
        WHERE (f.owner_uid=? OR p.usr_uid IS NOT NULL) AND f.id<? ORDER BY f.id DESC LIMIT 51",$uid,$uid,$before)->fetchAll(PDO::FETCH_COLUMN);
    $rows=[];
    foreach(array_slice($ids,0,50) as $id) {
        $t=fu_task($id);
        if (fu_access($t,$uid)) $rows[]=['id'=>$id,'title'=>$t['title'],'state'=>FU_STATES[$t['state']],'due'=>$t['due_at'],'parent'=>$t['parent_id']];
    }
    return ['rows'=>$rows,'before'=>count($ids)>50?$ids[49]:null];
}
