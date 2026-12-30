<?php
require_once __DIR__ . '/_audit.php';

function bale_query($sql, ...$args)
{
    $q = emcore_db()->prepare($sql);
    $q->execute($args);
    return $q;
}

function bale_check($ok, $status=409)
{
    if (!$ok) throw new EmcoreHttpException($status, 'درخواست نامعتبر یا منقضی است. وضعیت اتصال را دوباره بررسی کنید.');
}

function bale_user_lock($uid)
{
    bale_check(bale_query("SELECT USR_UID FROM USERS WHERE USR_UID=? AND USR_STATUS='ACTIVE' FOR UPDATE", $uid)->fetch(), 403);
}

function bale_personal($action, $bot)
{
    $uid = emcore_current_user()['USR_UID'];
    $extra = [];
    if ($action !== 'status') {
        emcore_require_csrf();
        bale_user_lock($uid);
        $old = bale_query('SELECT version_id FROM emcore_bale_links WHERE usr_uid=? FOR UPDATE', $uid)->fetchColumn();
        bale_check(($old ?: '') === ($_POST['version_id'] ?? ''));
        if ($action === 'start') {
            $token = bin2hex(random_bytes(24));
            bale_query('DELETE FROM emcore_bale_pairs WHERE usr_uid=?', $uid);
            bale_query('INSERT INTO emcore_bale_pairs (usr_uid,ticket,token_hash,expires_at)
                VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE))',
                $uid, bin2hex(random_bytes(16)), hash('sha256',$token));
            $extra['url'] = "https://ble.ir/$bot?start=$token";
        } elseif ($action === 'disconnect') {
            bale_check($old);
            bale_query('DELETE FROM emcore_bale_pairs WHERE usr_uid=?', $uid);
            bale_query('DELETE FROM emcore_bale_links WHERE usr_uid=?', $uid);
            emcore_audit('bale_link','delete','bale_link',$uid,['connected'=>true],null);
        } else {
            $ticket = emcore_string('ticket',true,32);
            if ($action === 'confirm') {
                $pair = bale_query('SELECT * FROM emcore_bale_pairs WHERE usr_uid=? AND ticket=?
                    AND accepted_at IS NOT NULL AND expires_at>UTC_TIMESTAMP() FOR UPDATE', $uid,$ticket)->fetch();
                bale_check($pair);
                bale_query('DELETE FROM emcore_bale_links WHERE usr_uid=?',$uid);
                bale_query('INSERT INTO emcore_bale_links (usr_uid,bale_id,chat_id,display_name,version_id,verified_at)
                    VALUES (?,?,?,?,?,UTC_TIMESTAMP())',$uid,$pair['bale_id'],$pair['chat_id'],$pair['display_name'],bin2hex(random_bytes(16)));
                emcore_audit('bale_link',$old?'update':'create','bale_link',$uid,
                    $old?['connected'=>true]:null,['connected'=>true]);
            }
            bale_check(bale_query('DELETE FROM emcore_bale_pairs WHERE usr_uid=? AND ticket=?',$uid,$ticket)->rowCount());
        }
    }
    $link = bale_query('SELECT display_name,bale_id,version_id,test_state FROM emcore_bale_links WHERE usr_uid=?',$uid)->fetch();
    $pair = bale_query('SELECT ticket,display_name,bale_id,accepted_at,TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),expires_at) AS seconds_left
        FROM emcore_bale_pairs WHERE usr_uid=? AND expires_at>UTC_TIMESTAMP()',$uid)->fetch();
    return ['link'=>$link,'pair'=>$pair,'csrf_token'=>emcore_csrf_token()] + $extra;
}

function bale_receive($bot)
{
    $update = emcore_string('update_id',true,18);
    bale_check(ctype_digit($update),422);
    $prior = bale_query('SELECT result_json FROM emcore_bale_updates WHERE bot_name=? AND update_id=?',$bot,$update)->fetchColumn();
    if ($prior !== false) return json_decode($prior,true);
    $user = emcore_string('bale_id',true,16);
    $chat = emcore_string('chat_id',true,16);
    bale_check(ctype_digit($user) && preg_match('/^-?[0-9]+$/D',$chat) && ($_POST['chat_type']??'')==='private',422);
    $data = emcore_string('payload',true,64);
    $result = ['state'=>'expired'];
    if (preg_match('/^[a-f0-9]{48}$/D',$data)) {
        $hash = hash('sha256',$data);
        $ticket = bale_query('SELECT ticket FROM emcore_bale_pairs WHERE token_hash=? AND expires_at>UTC_TIMESTAMP() FOR UPDATE',$hash)->fetchColumn();
        if ($ticket) {
            bale_query('UPDATE emcore_bale_pairs SET token_hash=NULL,bale_id=?,chat_id=?,display_name=? WHERE ticket=?',
                $user,$chat,emcore_string('display_name',true,160),$ticket);
            $result = ['state'=>'challenge','ticket'=>$ticket];
        }
    } elseif (preg_match('/^(yes|no):([a-f0-9]{32})$/D',$data,$match)) {
        $accept = $match[1]==='yes';
        $sql = $accept ? 'UPDATE emcore_bale_pairs SET accepted_at=UTC_TIMESTAMP()' : 'DELETE FROM emcore_bale_pairs';
        if (bale_query($sql.' WHERE ticket=? AND bale_id=? AND chat_id=? AND accepted_at IS NULL AND expires_at>UTC_TIMESTAMP()',
                $match[2],$user,$chat)->rowCount()) {
            $result = ['state'=>$accept?'accepted':'cancelled'];
        }
    }
    bale_query('INSERT INTO emcore_bale_updates VALUES (?,?,?,UTC_TIMESTAMP())',$bot,$update,json_encode($result));
    return $result;
}

function bale_service($action,$bot)
{
    if ($action==='followup' || ($action==='result' && ($_POST['kind']??'')==='followup')) {
        require_once __DIR__.'/_followup_bale.php';
        return $action==='followup'?fu_bale():fu_result();
    }
    if ($action==='receive') return bale_receive($bot);
    if ($action==='health') {
        bale_query('SELECT version_id FROM emcore_bale_links LIMIT 0');
        return ['bot'=>$bot];
    }
    if ($action==='claim') {
        $row = bale_query("SELECT l.version_id,l.chat_id FROM emcore_bale_links l JOIN USERS u
            ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=l.usr_uid
            WHERE u.USR_STATUS='ACTIVE' AND l.test_state='pending' ORDER BY verified_at LIMIT 1 FOR UPDATE")->fetch();
        if ($row) bale_query("UPDATE emcore_bale_links SET test_state='unknown',test_at=UTC_TIMESTAMP() WHERE version_id=?",$row['version_id']);
        if (!$row && ($_POST['admin_tests']??'')==='1') {
            require_once __DIR__.'/_notification_policy.php';
            $row=nt_claim_test();
        }
        if (!$row && ($_POST['reminders']??'')==='1') {
            require_once __DIR__.'/_reminder_engine.php';
            $row=rm_tick();
            if (!$row) {
                require_once __DIR__.'/_followup_bale.php';
                $row=fu_claim();
            }
        }
        return ['job'=>$row];
    }
    if (($_POST['kind']??'')==='reminder') {
        require_once __DIR__.'/_reminder_engine.php';
        return rm_result();
    }
    $state = emcore_string('state',true,12);
    bale_check(in_array($state,['sent','failed'],true),422);
    if (($_POST['kind']??'')==='admin_test') {
        bale_query("UPDATE emcore_notification_tests SET state=?,processed_at=UTC_TIMESTAMP()
            WHERE request_id=? AND state='unknown'",$state,emcore_string('version_id',true,32));
        return [];
    }
    bale_query("UPDATE emcore_bale_links SET test_state=? WHERE version_id=? AND test_state='unknown'",
        $state,emcore_string('version_id',true,32));
    return [];
}

$action = emcore_action(['status','start','cancel','disconnect','confirm','receive','health','claim','result','followup']);
$bot = (string)getenv('EMCORE_BALE_NAME');
// Optional Windows pilot configuration outside workflow/public_html.
$pilotFile = dirname(__DIR__, 2) . '/emcore-bale-private/settings.json';
$pilot = null;
if ($bot === '' && is_file($pilotFile)) {
    $pilot = json_decode((string)@file_get_contents($pilotFile), true);
    bale_check(is_array($pilot) && preg_match('/^[a-f0-9]{64}$/D', $pilot['key'] ?? ''),503);
    $bot = $pilot['bot'] ?? '';
}
bale_check(preg_match('/^[A-Za-z0-9_]{3,64}$/D',$bot),503);
$service = in_array($action,['receive','health','claim','result','followup'],true);
if ($service) {
    bale_check(in_array($_SERVER['HTTPS'] ?? '', ['on','1'],true),403);
    if ($pilot !== null) {
        bale_check(($_SERVER['REMOTE_ADDR'] ?? '') === ($pilot['host'] ?? null),403);
    }
    $key = $pilot['key'] ?? (string)getenv('EMCORE_BALE_SERVICE_KEY');
    bale_check(strlen($key)>=32 && hash_equals($key,$_SERVER['HTTP_X_EMCORE_SERVICE']??''),403);
} else {
    emcore_current_user();
}
$db = emcore_db();
$db->beginTransaction();
try {
    $out = $service ? bale_service($action,$bot) : bale_personal($action,$bot);
    $db->commit();
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    if ($e instanceof PDOException && $e->getCode()==='23000') {
        throw new EmcoreHttpException(409,'اتصال تکراری است. وضعیت حساب را بررسی کنید.');
    }
    if ($e instanceof PDOException) {
        throw new RuntimeException('Bale database operation failed.');
    }
    throw $e;
}
emcore_json(['success'=>true,'data'=>$out]);
