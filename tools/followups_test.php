<?php
if (PHP_SAPI!=='cli'||!isset($csrf)) exit;
$db->exec("INSERT INTO emcore_notification_grants VALUES('$a','reminders','user','$b',1,1,1)");
function work_test($config=[]) {
    global $db,$p,$b;
    $rule=reminder_test('save',$config+['targets'=>['self','user:'.$b],'work'=>'any','template'=>0]+$p)['id'];
    $db->exec("UPDATE emcore_reminders SET next_at=UTC_TIMESTAMP() WHERE id=$rule");
    $job=tick_test();
    $id=$db->query("SELECT MAX(id) FROM emcore_followups")->fetchColumn();
    return [$id,$job];
}
function act_test($id,$verb,$rev=1,$who='a',$args=[],$status=200) {
    return reminder_test('act',$args+compact('id','verb','rev'),$status,['who'=>$who]);
}
[$id,$job]=work_test(['work'=>'all','review'=>'1']);
check_test($job['kind']==='reminder' && isset($job['reply_markup']));
$token=substr($job['reply_markup']['inline_keyboard'][0][0]['callback_data'],3);
$args=['token'=>$token,'bale_id'=>345,'chat_id'=>345,'kind'=>'click'];
call_test('followup',['chat_id'=>55]+$args,403,true);
$reply=call_test('followup',$args,200,true);
$confirm=substr($reply['reply_markup']['inline_keyboard'][0][0]['callback_data'],3);
foreach ([1,2] as $_) call_test('followup',['token'=>$confirm]+$args,200,true);
check_test($db->query("SELECT COUNT(*) FROM emcore_followup_events WHERE verb='seen'")->fetchColumn()==1);
$cancel=substr($reply['reply_markup']['inline_keyboard'][1][0]['callback_data'],3);
call_test('followup',['token'=>$cancel]+$args,200,true);
call_test('followup',['token'=>$confirm]+$args,403,true);
$db->exec("UPDATE emcore_notification_grants SET can_send=0 WHERE module_key='reminders'");
reminder_test('timeline',compact('id'),403,['who'=>'b']);
fu_check_access();
check_test($db->query("SELECT COUNT(*) FROM emcore_followup_jobs WHERE reason='lost'")->fetchColumn()==1);
$db->exec("UPDATE emcore_notification_grants SET can_send=1 WHERE module_key='reminders'");
act_test($id,'later',1,'b');
act_test($id,'finish',1,'a',['note'=>'اول']);
check_test(fu_task($id)['state']==='open');
act_test($id,'finish',1,'b');
check_test(fu_task($id)['state']==='review');
act_test($id,'approve',2,'b',[],403);
act_test($id,'return',2,'a',[],422);
act_test($id,'return',2,'a',['note'=>'اصلاح']);
check_test(fu_task($id)['round_no']==2);
$doc=['attachment'=>'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','ext'=>'png'];
$db->exec("INSERT INTO emcore_notification_file_rights VALUES('$b',1,1)");
$link=$db->query("SELECT version_id FROM emcore_bale_links WHERE usr_uid='$b'")->fetchColumn();
require_once __DIR__.'/_followup_bale.php';
function fixture_token($id,$link,$params) {
    return substr(fu_button(fu_task($id),$link,'test',$params)['callback_data'],3);
}
foreach(['normal','internal','secret'] as $level) {
    $prompt=fixture_token($id,$link,['verb'=>'file','target'=>$level,'confirm'=>'reply','prompt'=>bin2hex(random_bytes(12))]);
    $fields=['kind'=>'file','token'=>$prompt]+$args;
    if ($level==='secret') {call_test('followup',$fields,403,true);continue;}
    check_test(call_test('followup',$fields,200,true)['upload']);
    call_test('followup',$fields+$doc,200,true);
}
act_test($id,'file',3,'a',['ext'=>'pdf']+$doc,422);
foreach(['internal','normal','secret'] as $level) {
    act_test($id,'file',3,'a',['level'=>$level]+$doc);
    $event=reminder_test('timeline',compact('id'))['events'][0]['id'];
    check_test(reminder_test('download',compact('id','event'))['attachment']===$doc['attachment']);
    check_test((bool)nt_file_allowed($a,'receive',$level)===($level==='normal'));
    $download=fixture_token($id,$link,['download'=>$event]);
    call_test('followup',['token'=>$download]+$args,$level==='normal'?200:403,true);
}
act_test($id,'finish',3);
act_test($id,'finish',3,'b');
act_test($id,'approve',4);
check_test(fu_task($id)['state']==='done');
[$otherTask]=work_test(['targets'=>['self']]);
reminder_test('download',['id'=>$otherTask,'event'=>$event],403);
reminder_test('timeline',['id'=>$otherTask],403,['who'=>'b']);
act_test($otherTask,'collaborate',1,'a',['target'=>'user:'.$b]);
$child=$db->query("SELECT MAX(id) FROM emcore_followups")->fetchColumn();
act_test($child,'finish',1,'b');
check_test(fu_task($otherTask)['state']==='open');
act_test($otherTask,'transfer',1,'a',['target'=>'user:'.$b]);
act_test($otherTask,'finish',2,'a',[],403);
act_test($otherTask,'finish',2,'b');
[$raceTask]=work_test();
check_test(count(reminder_test('tasks')['rows'])>0);
file_put_contents('/tmp/task-id',$raceTask);
echo "Follow-up integration passed\n";
