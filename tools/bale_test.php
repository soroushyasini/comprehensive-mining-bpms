<?php
if (PHP_SAPI !== 'cli' || getenv('EMCORE_DB_DSN') !== 'mysql:host=db;dbname=fixture;charset=utf8mb4') exit(1);
function check_test($pass) {
    if (!$pass) throw new Exception('fixture assertion failed');
}
function call_test($action,$fields=[],$expected=200,$service=false) {
    static $cookie='';
    $headers = ['Content-Type: application/x-www-form-urlencoded','Cookie: '.$cookie];
    if ($service) $headers[]='X-Emcore-Service: '.getenv('EMCORE_BALE_SERVICE_KEY');
    $ctx=stream_context_create(['http'=>['method'=>'POST','header'=>$headers,'ignore_errors'=>true,
        'content'=>http_build_query(['action'=>$action]+$fields)]]);
    $body=file_get_contents('http://127.0.0.1:8181/',$use_include_path=false,$ctx);
    foreach ($http_response_header as $h) if (preg_match('/^Set-Cookie: ([^;]+)/i',$h,$m)) $cookie=$m[1];
    if (!str_contains($http_response_header[0]," $expected ")) throw new Exception($action.' '.$body);
    $res=json_decode($body,true,512,JSON_THROW_ON_ERROR);
    return $res['data']??[];
}
call_test('health',[],403);
call_test('status',['who'=>'c'],401);
call_test('start',[],403);
$csrf=['csrf_token'=>call_test('status')['csrf_token']];
function pair_test($who,$id,$n,$version='') {
    global $csrf;
    $fields=$csrf+['who'=>$who,'version_id'=>$version];
    $start=call_test('start',$fields);
    $token=explode('start=',$start['url'])[1];
    $base=['bale_id'=>$id,'chat_id'=>$id,'display_name'=>'آزمایش','chat_type'=>'private'];
    $input=$base+['update_id'=>$n,'payload'=>$token];
    call_test('receive',['chat_type'=>'group']+$input,422,true);
    $answer=call_test('receive',$input,200,true);
    check_test($answer===call_test('receive',$input,200,true));
    check_test(call_test('receive',['update_id'=>$n+1]+$input,200,true)['state']==='expired');
    $ticket=$answer['ticket'];
    $fields['ticket']=$ticket;
    call_test('confirm',$fields,409);
    $yes=$base+['update_id'=>$n+3,'payload'=>'yes:'.$ticket];
    check_test(call_test('receive',['bale_id'=>77,'update_id'=>$n+2]+$yes,200,true)['state']==='expired');
    check_test(call_test('receive',$yes,200,true)['state']==='accepted');
    return $fields;
}
$a=pair_test('a',12345,1);
$ver=call_test('confirm',$a)['link']['version_id'];
call_test('confirm',$a,409);
call_test('confirm',pair_test('b',12345,10),409);
$job=call_test('claim',[],200,true)['job'];
check_test($job['version_id']===$ver);
call_test('result',['version_id'=>$ver,'state'=>'sent'],200,true);
check_test(call_test('status')['link']['test_state']==='sent');
$v2=call_test('confirm',pair_test('a',999,20,$ver))['link']['version_id'];
call_test('disconnect',$csrf+['version_id'=>$ver],409);
check_test(!call_test('disconnect',$csrf+['version_id'=>$v2])['link']);
check_test(!call_test('claim',[],200,true)['job']);
$db=new PDO(getenv('EMCORE_DB_DSN'),'root','');
$expired=call_test('start',$csrf);
$db->exec('UPDATE emcore_bale_pairs SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 MINUTE)');
check_test(!call_test('status')['pair']);
check_test(call_test('receive',['update_id'=>50,'payload'=>explode('start=',$expired['url'])[1],
    'bale_id'=>77,'chat_id'=>77,'chat_type'=>'private','display_name'=>'fixture'],200,true)['state']==='expired');
check_test($db->query('SELECT COUNT(*) FROM emcore_audit_log')->fetchColumn()==3);
echo "Bale PHP integration passed\n";
