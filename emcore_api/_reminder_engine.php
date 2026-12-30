<?php
require_once __DIR__.'/_notification_policy.php';
require_once __DIR__.'/_reminder_clock.php';
require_once __DIR__.'/_followups.php';

function rm_permission($uid,$module,$cap='read')
{
    return (bool)nt_query("SELECT 1 FROM emcore_user_permissions p JOIN emcore_modules m ON m.module_key=p.module_key
        WHERE m.is_active=1 AND p.usr_uid=? AND p.module_key=? AND p.can_$cap=1",$uid,$module)->fetchColumn();
}
function rm_allowed($uid,$r)
{
    return nt_active($uid) && rm_permission($uid,'reminders') && rm_permission($uid,'reminders','create')
        && ($r['module']==='reminders' || rm_permission($uid,$r['module']));
}
function rm_people($uid,$r,$stage)
{
    $targets=$stage?$r['alerts'][$stage-1]['targets']:$r['targets'];
    $all=[];
    foreach ($targets as $target) {
        if ($target==='self') $all[]=$uid;
        else {
            [$type,$id]=explode(':',$target,2);
            foreach (nt_recipients($uid,$r['module'],$type,$id,'send') as $who) $all[]=$who;
        }
    }
    return array_values(array_unique($all));
}
function rm_source($id)
{
    return nt_query("SELECT a.due_on FROM emcore_contract_actions a JOIN emcore_contracts c ON c.id=a.contract_id
        WHERE a.id=? AND a.status IN ('open','in_progress') AND c.deleted_at IS NULL AND c.merged_into IS NULL",$id)->fetchColumn();
}
function rm_anchor($date,$clock,$before)
{
    return (new DateTimeImmutable($date.' '.$clock,new DateTimeZone('Asia/Tehran')))->modify("-$before days")->getTimestamp();
}
function rm_close($id,$state)
{
    nt_query("UPDATE emcore_reminders SET state=?,next_at=NULL,revision=revision+1 WHERE id=?",$state,$id);
    nt_query("UPDATE emcore_reminder_occurrences SET closed_at=UTC_TIMESTAMP() WHERE reminder_id=? AND closed_at IS NULL",$id);
    nt_query("UPDATE emcore_reminder_deliveries d JOIN emcore_reminder_occurrences o ON o.id=d.occurrence_id
        SET d.state='cancelled',d.updated_at=UTC_TIMESTAMP() WHERE o.reminder_id=? AND d.state='pending'",$id);
}
function rm_generate($row,$r,$at)
{
    nt_query('INSERT INTO emcore_reminder_occurrences(reminder_id,revision,seq_no,due_at,title) VALUES(?,?,?,?,?)',
        $row['id'],$row['revision'],$row['next_no'],rm_utc($at),$row['title']);
    $oid=emcore_db()->lastInsertId();
    if (($r['work']??'off')!=='off') fu_create($oid,$row['owner_uid'],$r,rm_people($row['owner_uid'],$r,0));
    $base=$r['source']?rm_anchor($r['source_date'],$r['clock'],0):$at;
    $stages=[$at];
    foreach ($r['alerts'] as $alert) $stages[]=rm_delay($base,$alert['minutes'],$r['calendar']);
    foreach ($stages as $stage=>$time) {
        foreach (rm_people($row['owner_uid'],$r,$stage) as $person) {
            nt_query("INSERT INTO emcore_reminder_deliveries(occurrence_id,usr_uid,stage,scheduled_at,available_at,updated_at)
                VALUES(?,?,?,?,?,UTC_TIMESTAMP())",$oid,$person,$stage,rm_utc($time),rm_utc($time));
        }
    }
    $i=$row['next_no']+1;
    // Keep only one overdue recurrence after an outage.
    while (($next=rm_at($r,$i)) && $next['at']<=time()) $i++;
    nt_query('UPDATE emcore_reminders SET next_no=?,next_at=? WHERE id=?',$i,rm_utc($next['at']??null),$row['id']);
}
function rm_tick()
{
    if (!nt_query("SELECT is_active FROM emcore_modules WHERE module_key='reminders'")->fetchColumn()) return false;
    $due=nt_query("SELECT * FROM emcore_reminders WHERE state='active' AND
        (source_action IS NOT NULL OR next_at<=UTC_TIMESTAMP()) ORDER BY id FOR UPDATE")->fetchAll();
    foreach ($due as $row) {
        $r=json_decode($row['rule_json'],true);
        if (!rm_allowed($row['owner_uid'],$r)) {rm_close($row['id'],'blocked');continue;}
        if ($r['source']) {
            $date=rm_source($r['source']);
            if (!$date) {rm_close($row['id'],'done');continue;}
            if ($date!==$r['source_date']) {
                rm_close($row['id'],'superseded');
                $r['anchor']=rm_anchor($date,$r['clock'],$r['before']);
                $r['source_date']=$date;
                nt_query("UPDATE emcore_reminders SET state='active',next_no=0,next_at=?,rule_json=? WHERE id=?",
                    rm_utc($r['anchor']),json_encode($r),$row['id']);
                continue;
            }
        }
        if ($row['next_at'] && $row['next_at']<=gmdate('Y-m-d H:i:s')) {
            try {rm_generate($row,$r,strtotime($row['next_at'].' UTC'));}
            catch (EmcoreHttpException $e) {rm_close($row['id'],'blocked');}
        }
    }
    $jobs=nt_query("SELECT d.*,o.title,o.due_at,o.closed_at,r.owner_uid,r.rule_json,r.state AS rule_state,r.template_id,
        l.chat_id,l.version_id,f.id AS task_id FROM emcore_reminder_deliveries d JOIN emcore_reminder_occurrences o ON d.occurrence_id=o.id
        LEFT JOIN emcore_followups f ON f.occurrence_id=o.id AND f.parent_id IS NULL
        JOIN emcore_reminders r ON r.id=o.reminder_id LEFT JOIN emcore_bale_links l ON l.usr_uid=d.usr_uid
        WHERE d.state='pending' AND d.available_at<=UTC_TIMESTAMP() AND (f.state IS NULL OR f.state<>'review') ORDER BY d.available_at,d.id LIMIT 30 FOR UPDATE")->fetchAll();
    foreach ($jobs as $job) {
        $r=json_decode($job['rule_json'],true);
        $ok=$job['rule_state']==='active' && !$job['closed_at'] && rm_allowed($job['owner_uid'],$r)
            && in_array($job['usr_uid'],rm_people($job['owner_uid'],$r,$job['stage']),true)
            && (!$job['stage'] || nt_query('SELECT enabled FROM emcore_reminder_templates WHERE id=? AND revision=?',
                $job['template_id'],$r['template_rev'])->fetchColumn());
        $task=$job['task_id']?fu_task($job['task_id'],true):null;
        if ($task && !$job['stage'] && !fu_member($task,$job['usr_uid'])) $ok=false;
        if (!$ok || !$job['chat_id']) {
            nt_query("UPDATE emcore_reminder_deliveries SET state=?,updated_at=UTC_TIMESTAMP() WHERE id=?",
                $ok?'internal':'cancelled',$job['id']);
            continue;
        }
        $token=bin2hex(random_bytes(16));
        nt_query("UPDATE emcore_reminder_deliveries SET attempt=?,attempts=attempts+1,state='unknown',updated_at=UTC_TIMESTAMP() WHERE id=?",$token,$job['id']);
        nt_query("INSERT INTO emcore_reminder_attempts(token,delivery_id,started_at,result) VALUES(?,?,UTC_TIMESTAMP(),'unknown')",$token,$job['id']);
        $local=rm_local(strtotime($job['scheduled_at'].' UTC'));
        $text=($job['stage']?'هشدار تأخیر':'یادآوری').' · EMCORE'."\n".$job['title']."\n".rm_jalali($local).' '.$local->format('H:i');
        $result=['kind'=>'reminder','version_id'=>$token,'chat_id'=>$job['chat_id'],'text'=>$text];
        if ($task && fu_access($task,$job['usr_uid'])) {
            require_once __DIR__.'/_followup_bale.php';
            $result['reply_markup']=fu_keys($task,$job['usr_uid'],$job['version_id']);
            $result['text'].="\n".'کار #'.$task['id'].' · '.fu_name($task['owner_uid']);
        }
        return $result;
    }
    return false;
}
function rm_result()
{
    $token=emcore_string('version_id',true,32);
    $result=emcore_string('state',true,12);
    rm_ok(in_array($result,['sent','failed','retry'],true));
    $row=nt_query("SELECT * FROM emcore_reminder_deliveries WHERE attempt=? AND state='unknown' FOR UPDATE",$token)->fetch();
    if (!$row) return [];
    $retry=$result==='retry' && $row['attempts']<5;
    $seconds=max(rm_num($_POST['delay']??0,86400),15*(2**min(6,$row['attempts'])));
    nt_query("UPDATE emcore_reminder_attempts SET finished_at=UTC_TIMESTAMP(),result=? WHERE token=?",$result,$token);
    nt_query("UPDATE emcore_reminder_deliveries SET state=?,updated_at=UTC_TIMESTAMP(),available_at=? WHERE id=?",
        $retry?'pending':($result==='sent'?'sent':'failed'),rm_utc(time()+$seconds),$row['id']);
    return [];
}
