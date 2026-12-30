<?php
require_once __DIR__.'/_reminder_engine.php';

function rm_target($v)
{
    rm_ok(is_string($v) && preg_match('/^(self|primary|group:[1-9][0-9]*|user:[a-zA-Z0-9]{32})$/D',$v));
    return $v;
}
function rm_template($p,$uid)
{
    rm_ok(rm_permission($uid,'notification_admin') && rm_permission($uid,'notification_admin','update'),'دسترسی ندارید',403);
    $name=emcore_minutes_text($p['name']??null,100,true);
    rm_calendar($p);
    rm_ok(is_array($p['stages']??null) && count($p['stages'])>=1 && count($p['stages'])<=6);
    $last=0;
    foreach ($p['stages'] as $s) {
        rm_target($s['target']);
        $last=rm_num($s['min'],525600,$last+1);
        $last=rm_num($s['max'],525600,$last);
    }
    $id=rm_num($p['id']??0,2147483647);
    $before=null;
    $enabled=(int)!empty($p['enabled']);
    if ($id) {
        $before=nt_query('SELECT * FROM emcore_reminder_templates WHERE id=? FOR UPDATE',$id)->fetch();
        rm_ok($before && (int)$before['revision']===(int)$p['revision'],'الگو تغییر کرده است',409);
        nt_query('UPDATE emcore_reminder_templates SET title=?,definition=?,enabled=?,revision=revision+1 WHERE id=?',
            $name,json_encode($p),$enabled,$id);
    } else {
        nt_query('INSERT INTO emcore_reminder_templates(title,definition,enabled) VALUES(?,?,?)',$name,json_encode($p),$enabled);
        $id=(int)emcore_db()->lastInsertId();
    }
    emcore_audit('reminders',$before?'update':'create','template',$id,$before,$p);
}

function rm_rule($p,$uid)
{
    $work=$p['work']??'off';
    rm_ok(in_array($work,['off','any','all'],true));
    $review=$work!=='off' && ($p['review']??'0')==='1';
    $module=emcore_minutes_text($p['module']??null,64,true);
    rm_ok(rm_allowed($uid,['module'=>$module]),'دسترسی به مبدأ ندارید',403);
    $title=emcore_minutes_text($p['title']??null,240,true);
    $clock=emcore_minutes_time($p['clock']??null);
    rm_ok($clock,'ساعت را وارد کنید');
    $mode=$p['mode']??'';
    $source=null; $source_date=null; $before=0;
    if ($mode==='contract') {
        rm_ok($module==='contracts');
        $source=rm_num($p['source'],PHP_INT_MAX,1);
        $source_date=rm_source($source);
        rm_ok($source_date,'پیگیری قرارداد باز یا دارای موعد نیست');
        $date=$source_date;
        $before=rm_num($p['before'],3650);
    } elseif ($mode==='relative') {
        $days=rm_num($p['days'],3650);
        $date=rm_local(time())->modify("+$days days")->format('Y-m-d');
    } else {
        rm_ok($mode==='fixed');
        $date=emcore_minutes_date(null,$p['date']??null)[1];
        rm_ok($date,'تاریخ الزامی است');
    }
    $anchor=rm_anchor($date,$clock,$before);
    rm_ok($anchor>time(),'زمان شروع باید در آینده باشد');
    $freq=$p['freq']??'once';
    rm_ok(in_array($freq,['once','day','week','month','year'],true));
    $step=rm_num($p['step']??1,365,1);
    $count=rm_num($p['count']??0,10000);
    $until=emcore_minutes_date(null,$p['until']??null)[1];
    if ($until) $until=rm_anchor($until,'23:59',0);
    rm_ok(!$until || $until>=$anchor,'پایان قبل از شروع است');
    $targets=$p['targets']??[];
    rm_ok(is_array($targets) && count($targets)>0 && count($targets)<=100,'گیرنده را انتخاب کنید');
    foreach ($targets as $target) {
        rm_ok(rm_target($target)!=='primary');
        rm_ok(rm_people($uid,['module'=>$module,'targets'=>[$target]],0),'گیرنده مجاز نیست یا گروه خالی است',403);
    }
    $template=rm_num($p['template']??0,2147483647);
    rm_ok(!$source || !$template || $freq==='once','برای جلوگیری از هشدار تکراری روی یک سررسید قرارداد، تکرار را یک‌بار بگذارید یا الگوی هشدار را بردارید.');
    $template_rev=null; $alerts=[]; $calendar=null;
    if ($template) {
        $t=nt_query("SELECT * FROM emcore_reminder_templates WHERE id=? AND enabled=1",$template)->fetch();
        rm_ok($t && (int)$t['revision']===(int)($p['template_rev']??0),'الگو تغییر کرده است',409);
        $template_rev=$t['revision'];
        $v=json_decode($t['definition'],true);
        $calendar=rm_calendar($v);
        foreach ($v['stages'] as $i=>$s) {
            $to=$s['target']==='primary'?$targets:[$s['target']];
            $minutes=rm_num($p['delays'][$i]??'',$s['max'],$s['min']);
            rm_ok(rm_people($uid,['module'=>$module,'targets'=>$to],0),'برای مقصد هشدار مجوز ارسال ندارید',403);
            $alerts[]=['minutes'=>$minutes,'targets'=>$to];
        }
    }
    return compact('title','anchor','module','mode','source','source_date','before','clock','freq','step','count','until',
        'targets','template','template_rev','calendar','alerts','work','review');
}

function rm_save($p,$uid,$preview)
{
    $id=rm_num($p['id']??0,2147483647);
    $hash=hash('sha256',json_encode($p));
    if (!$preview) {
        $request=emcore_minutes_request_id();
        $old=nt_query('SELECT id,request_hash FROM emcore_reminders WHERE owner_uid=? AND request_id=?',$uid,$request)->fetch();
        if ($old) {
            rm_ok($old['request_hash']===$hash,'درخواست تکراری با اطلاعات متفاوت',409);
            return ['id'=>$old['id']];
        }
    }
    $r=rm_rule($p,$uid);
    $times=[];
    for ($i=0;$i<3 && ($slot=rm_at($r,$i));$i++) {
        $base=$r['source']?rm_anchor($r['source_date'],$r['clock'],0):$slot['at'];
        $slot['warnings']=[];
        foreach ($r['alerts'] as $s) {
            $date=rm_local(rm_delay($base,$s['minutes'],$r['calendar']));
            $slot['warnings'][]=rm_jalali($date).' '.$date->format('H:i');
        }
        $times[]=$slot;
    }
    rm_ok($times,'هیچ نوبت معتبری وجود ندارد');
    if ($preview) return ['times'=>$times,'people'=>count(rm_people($uid,$r,0))];
    $before=null;
    $args=[$request,$hash,$r['title'],json_encode($r),$r['source'],$r['template']?:null,rm_utc($r['anchor'])];
    if ($id) {
        emcore_require_permission('reminders','update');
        $before=rm_owned($id,$uid,$p);
        rm_close($id,'superseded');
        nt_query("UPDATE emcore_reminders SET request_id=?,request_hash=?,title=?,rule_json=?,source_action=?,template_id=?,next_at=?,next_no=0,state='active' WHERE id=?",...array_merge($args,[$id]));
    } else {
        nt_query('INSERT INTO emcore_reminders(request_id,request_hash,title,rule_json,source_action,template_id,next_at,owner_uid,created_at)
            VALUES(?,?,?,?,?,?,?,?,UTC_TIMESTAMP())',...array_merge($args,[$uid]));
        $id=(int)emcore_db()->lastInsertId();
    }
    emcore_audit('reminders',$before?'update':'create','reminder',$id,$before,$r);
    return ['id'=>$id];
}
function rm_owned($id,$uid,$p)
{
    $row=nt_query('SELECT * FROM emcore_reminders WHERE owner_uid=? AND id=? FOR UPDATE',$uid,$id)->fetch();
    rm_ok($row && $row['state']==='active' && (int)$row['revision']===(int)($p['revision']??0),'یادآوری تغییر کرده یا بسته شده است',409);
    return $row;
}

function rm_list($uid)
{
    $admin=rm_permission($uid,'notification_admin');
    $manage=$admin && rm_permission($uid,'notification_admin','update');
    $can=emcore_module_permissions('reminders');
    $modules=nt_query("SELECT m.module_key,m.name_fa FROM emcore_modules m JOIN emcore_user_permissions p ON p.module_key=m.module_key
        WHERE m.is_active=1 AND p.usr_uid=? AND p.can_read=1 ORDER BY m.sort_order",$uid)->fetchAll();
    $targets=nt_query("SELECT g.module_key,CONCAT(g.target_type,':',g.target_id) AS code,
        CASE WHEN g.target_type='group' THEN CONCAT('گروه · ',n.title) ELSE CONCAT_WS(' ',u.USR_FIRSTNAME,u.USR_LASTNAME,u.USR_USERNAME) END AS label
        FROM emcore_notification_grants g LEFT JOIN emcore_notification_groups n ON g.target_type='group' AND CAST(n.id AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci=g.target_id
        LEFT JOIN USERS u ON g.target_type='user' AND CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=g.target_id
        WHERE g.usr_uid=? AND g.can_send=1 AND (n.is_active=1 OR u.USR_STATUS='ACTIVE')",$uid)->fetchAll();
    $destinations=$manage?nt_query("SELECT CONCAT('group:',id) code,title AS label FROM emcore_notification_groups WHERE is_active=1
        UNION ALL SELECT CONCAT('user:',CONVERT(USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci),
        CONVERT(CONCAT_WS(' ',USR_FIRSTNAME,USR_LASTNAME,USR_USERNAME) USING utf8mb4) COLLATE utf8mb4_unicode_ci FROM USERS WHERE USR_STATUS='ACTIVE'")->fetchAll():[];
    $templates=nt_query('SELECT * FROM emcore_reminder_templates'.($manage?'':' WHERE enabled=1'))->fetchAll();
    $rules=nt_query('SELECT id,title,revision,state,rule_json,next_at,next_no FROM emcore_reminders WHERE owner_uid=? ORDER BY id DESC',$uid)->fetchAll();
    $where=$admin?'1=1':'r.owner_uid=?';
    $jobs=nt_query("SELECT d.id,d.stage,d.state,d.scheduled_at,d.attempts,d.updated_at,
        IF(r.owner_uid=?,o.title,CONCAT('یادآوری شماره ',r.id)) AS title,o.seq_no,
        CONCAT_WS(' ',u.USR_FIRSTNAME,u.USR_LASTNAME) recipient FROM emcore_reminder_deliveries d
        JOIN emcore_reminder_occurrences o ON o.id=d.occurrence_id JOIN emcore_reminders r ON r.id=o.reminder_id
        LEFT JOIN USERS u ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=d.usr_uid
        WHERE $where ORDER BY (d.state='unknown') DESC,d.id DESC LIMIT 200",...($admin?[$uid]:[$uid,$uid]))->fetchAll();
    $inbox=nt_query("SELECT o.title,d.scheduled_at,d.stage FROM emcore_reminder_deliveries d
        JOIN emcore_reminder_occurrences o ON o.id=d.occurrence_id
        WHERE d.usr_uid=? AND d.state NOT IN ('cancelled','pending') AND d.scheduled_at<=UTC_TIMESTAMP()
        ORDER BY d.scheduled_at DESC LIMIT 100",$uid)->fetchAll();
    $sources=[];
    if (rm_permission($uid,'contracts') && nt_query("SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='emcore_contract_actions'")->fetchColumn()) {
        $sources=nt_query("SELECT a.id,a.title,a.due_fa FROM emcore_contract_actions a JOIN emcore_contracts c ON c.id=a.contract_id
            WHERE a.status IN ('open','in_progress') AND a.due_on IS NOT NULL AND c.deleted_at IS NULL AND c.merged_into IS NULL ORDER BY a.due_on DESC")->fetchAll();
    }
    $today=rm_jalali(rm_local(time()));
    return compact('admin','manage','can','modules','targets','destinations','templates','rules','jobs','inbox','sources','today');
}

$action=emcore_action(['list','save','preview','cancel','done','template','resolve','tasks','timeline','act','download']);
$uid=emcore_require_permission('reminders','read')['USR_UID'];
rm_ok(rm_permission($uid,'reminders'),'مرکز یادآوری غیرفعال است',403);
$db=emcore_db();
$db->beginTransaction();
try {
    $out=[];
    if ($action==='list') $out=rm_list($uid);
    else {
        emcore_require_csrf();
        $p=json_decode(emcore_string('payload',true,$action==='act'?1450000:30000),true);
        rm_ok(is_array($p));
        if ($action==='tasks') $out=fu_list($uid,rm_num($p['before']??PHP_INT_MAX,PHP_INT_MAX,1));
        elseif ($action==='timeline') $out=fu_view(fu_task(rm_num($p['id'],PHP_INT_MAX,1)),$uid);
        elseif ($action==='act') $out=fu_act($uid,$p,'panel',emcore_minutes_request_id());
        elseif ($action==='download') $out=fu_download(fu_task(rm_num($p['id'],PHP_INT_MAX,1)),$uid,rm_num($p['event'],PHP_INT_MAX,1),'panel');
        elseif ($action==='template') rm_template($p,$uid);
        elseif ($action==='resolve') {
            rm_ok(rm_permission($uid,'notification_admin') && rm_permission($uid,'notification_admin','update'),'دسترسی ندارید',403);
            $id=rm_num($p['id'],PHP_INT_MAX,1);
            $row=nt_query("SELECT * FROM emcore_reminder_deliveries WHERE id=? AND state IN ('unknown','failed')
                AND updated_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 MINUTE) FOR UPDATE",$id)->fetch();
            rm_ok($row,'نتیجه هنوز قطعی نیست یا دو دقیقه نگذشته است',409);
            $state=$p['retry']?'pending':'cancelled';
            nt_query('UPDATE emcore_reminder_deliveries SET state=?,available_at=UTC_TIMESTAMP(),updated_at=UTC_TIMESTAMP() WHERE id=?',$state,$id);
            emcore_audit('reminders','update','delivery',$id,$row,['state'=>$state]);
        } elseif (in_array($action,['save','preview'],true)) $out=rm_save($p,$uid,$action==='preview');
        else {
            emcore_require_permission('reminders','update');
            $id=rm_num($p['id'],2147483647,1);
            $before=rm_owned($id,$uid,$p);
            rm_close($id,$action);
            emcore_audit('reminders','update','reminder',$id,$before,['state'=>$action]);
        }
    }
    $db->commit();
    emcore_json(['success'=>true,'data'=>$out,'csrf_token'=>emcore_csrf_token()]);
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    if ($e instanceof PDOException && $e->getCode()==='23000') throw new EmcoreHttpException(409,'درخواست یا نام تکراری است');
    throw $e;
}
