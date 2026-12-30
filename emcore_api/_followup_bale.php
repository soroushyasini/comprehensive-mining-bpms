<?php
require_once __DIR__.'/_reminder_engine.php';
function fu_button($t,$link,$label,$params,$short=false) {
    $token=bin2hex(random_bytes(12));
    nt_query("INSERT INTO emcore_followup_buttons(token,task_id,link_version,rev,params,expires,prompt) VALUES(?,?,?,?,?,?,?)",
        $token,$t['id'],$link,$t['rev'],json_encode($params),rm_utc(time()+($short?900:2592000)),$params['prompt']??null);
    return ['text'=>$label,'callback_data'=>'fu:'.$token];
}
function fu_keys($t,$uid,$link) {
    $keys=[];
    foreach (fu_options($t,$uid) as $op=>$targets) {
        if ($op==='file' && !nt_file_allowed($uid,'upload','internal')) continue;
        $keys[]=fu_button($t,$link,FU_VERBS[$op],['verb'=>$op]);
    }
    $keys[]=fu_button($t,$link,'وضعیت و سابقه',[]);
    return ['inline_keyboard'=>array_chunk($keys,2)];
}
function fu_card($t,$uid,$link) {
    $view=fu_view($t,$uid,'bale');
    $msg='#'.$t['id'].' · '.$t['title']."\n".$view['state'].' · '.$view['owner'];
    $files=[];
    foreach(array_slice($view['events'],0,8) as $e) {
        $at=rm_local(strtotime($e['stamp'].' UTC'));
        $msg.="\n".rm_jalali($at).' '.$at->format('H:i').' · '.$e['person'].' · '.$e['label'].' '.mb_substr($e['note'],0,160);
        if ($e['download']) $files[]=[fu_button($t,$link,'دریافت سند #'.$e['id'],['download'=>$e['id']])];
    }
    $keys=fu_keys($t,$uid,$link);
    $keys['inline_keyboard']=array_merge($keys['inline_keyboard'],$files);
    return ['text'=>mb_substr($msg,0,3900),'reply_markup'=>$keys];
}
function fu_bale() {
    $token=emcore_string('token',true,24);
    $user=nt_query("SELECT b.*,l.usr_uid FROM emcore_followup_buttons b JOIN emcore_bale_links l ON l.version_id=b.link_version
        WHERE b.token=? AND b.expires>UTC_TIMESTAMP() AND l.bale_id=? AND l.chat_id=? AND l.verified_at IS NOT NULL FOR UPDATE",
        $token,emcore_string('bale_id',true,20),emcore_string('chat_id',true,20))->fetch();
    rm_ok($user,'دکمه منقضی شده یا حساب تغییر کرده است',403);
    $uid=$user['usr_uid'];$link=$user['link_version'];
    $t=fu_task($user['task_id'],true);
    rm_ok(fu_access($t,$uid),'دسترسی ندارید',403);
    $p=json_decode($user['params'],true);
    $op=$p['verb']??null;
    if (isset($p['download'])) return fu_download($t,$uid,$p['download'],'bale');
    if (isset($p['cancel'])) {
        nt_query('DELETE FROM emcore_followup_buttons WHERE prompt=? AND link_version=?',$p['cancel'],$link);
    }
    if (!$op || $user['rev']!=$t['rev']) return fu_card($t,$uid,$link);
    $opts=fu_options($t,$uid);
    if (!isset($opts[$op])) return fu_card($t,$uid,$link);
    $header='#'.$t['id'].' · '.$t['title']."\n".FU_VERBS[$op]."\n";
    $choices=$opts[$op];
    if ($op==='file') $choices=['internal'=>'داخلی (پیش‌فرض)','normal'=>'عادی'];
    if ($choices && !isset($p['target'])) {
        $buttons=[];
        $offset=$p['offset']??0;
        foreach(array_slice($choices,$offset,12,true) as $code=>$name)
            $buttons[]=fu_button($t,$link,$name,['verb'=>$op,'target'=>$code],true);
        if (count($choices)>$offset+12) $buttons[]=fu_button($t,$link,'ادامه',['verb'=>$op,'offset'=>$offset+12],true);
        return ['text'=>$header.($op==='file'?'فایل از بله عبور می‌کند. سند محرمانه را فقط در پنل شرکت بارگذاری کنید. سطح را انتخاب کنید.':'مقصد را انتخاب کنید.'),
            'reply_markup'=>['inline_keyboard'=>array_chunk($buttons,2)]];
    }
    if ($choices) {
        rm_ok(isset($choices[$p['target']]),'مقصد دیگر مجاز نیست',403);
        $header.=$choices[$p['target']]."\n";
    }
    if (empty($p['confirm'])) {
        $p['prompt']=bin2hex(random_bytes(12));
        $buttons=[];
        if (!in_array($op,['comment','return','file'],true))
            $buttons[]=[fu_button($t,$link,'ثبت بدون توضیح',$p+['confirm'=>'plain'],true)];
        $reply=fu_button($t,$link,'پاسخ',$p+['confirm'=>'reply'],true);
        $buttons[]=[fu_button($t,$link,'انصراف',['cancel'=>$p['prompt']],true)];
        $instruction=$op==='file'?'فقط PDF، PNG یا JPG تا یک مگابایت. سند محرمانه نفرستید. کد زیر را در توضیح فایل بگذارید.':'برای ثبت با توضیح، کد زیر و سپس متن را در یک پیام بفرستید.';
        return ['text'=>$header.$instruction."\n".'#'.substr($reply['callback_data'],3).' ',
            'reply_markup'=>['inline_keyboard'=>$buttons]];
    }
    if ($p['confirm']==='reply') {
        rm_ok(($_POST['kind']??'')===($op==='file'?'file':'note'));
        $p['note']=emcore_string('note',$op!=='file',1200);
        if ($op==='file') {
            $p['level']=$p['target'];
            rm_ok(nt_file_allowed($uid,'upload',$p['level']),'بارگذاری مجاز نیست',403);
            if (!isset($_POST['attachment'])) return ['upload'=>true];
            $p['attachment']=emcore_string('attachment',true,1400000);
            $p['ext']=emcore_string('ext',true,5);
        }
    } else rm_ok(($_POST['kind']??'')==='click');
    $p['id']=$t['id'];$p['rev']=$user['rev'];
    fu_act($uid,$p,'bale','bot:'.$p['prompt']);
    return fu_card(fu_task($t['id'],true),$uid,$link);
}
function fu_claim() {
    nt_query('DELETE FROM emcore_followup_buttons WHERE expires<UTC_TIMESTAMP() LIMIT 50');
    fu_check_access();
    $rows=nt_query("SELECT j.*,l.version_id,l.chat_id FROM emcore_followup_jobs j LEFT JOIN emcore_bale_links l ON l.usr_uid=j.usr_uid
        WHERE j.state='pending' AND j.due_at<=UTC_TIMESTAMP() ORDER BY j.due_at,j.id LIMIT 15 FOR UPDATE")->fetchAll();
    foreach($rows as $j) {
        $t=fu_task($j['task_id'],true);
        $uid=$j['usr_uid'];
        if (!fu_access($t,$uid) || !$j['chat_id'] || $t['state']==='closed' ||
            ($j['reason']==='later' && !isset(fu_options($t,$uid)['later']))) {
            nt_query("UPDATE emcore_followup_jobs SET state=?,updated_at=UTC_TIMESTAMP() WHERE id=?",$j['chat_id']?'cancelled':'internal',$j['id']);
            continue;
        }
        $token=bin2hex(random_bytes(16));
        nt_query("UPDATE emcore_followup_jobs SET state='unknown',attempt=?,attempts=attempts+1,updated_at=UTC_TIMESTAMP() WHERE id=?",$token,$j['id']);
        $card=fu_card($t,$uid,$j['version_id']);
        $card['text']=($j['reason']==='later'?'یادآوری شخصی':FU_VERBS[$j['reason']])."\n".$card['text'];
        return ['kind'=>'followup','chat_id'=>$j['chat_id'],'version_id'=>$token]+$card;
    }
    return false;
}
function fu_result() {
    $state=emcore_string('state',true,12);
    rm_ok(in_array($state,['retry','failed','sent'],true));
    $delay=max(30,rm_num($_POST['delay']??0,86400));
    nt_query("UPDATE emcore_followup_jobs SET state=IF(?='retry',IF(attempts<5,'pending','failed'),?),due_at=IF(?='retry',?,due_at),updated_at=UTC_TIMESTAMP()
        WHERE attempt=? AND state='unknown'",$state,$state,$state,rm_utc(time()+$delay),emcore_string('version_id',true,32));
    return [];
}
