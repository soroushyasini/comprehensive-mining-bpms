<?php
require_once __DIR__.'/_audit.php';
require_once __DIR__.'/_module_permissions.php';
require_once __DIR__.'/_notification_policy.php';
const NT_MODULE='notification_admin';

function nt_assert($ok,$msg='اطلاعات ورودی معتبر نیست',$code=422)
{
    if (!$ok) throw new EmcoreHttpException($code,$msg);
}
function nt_bit($field)
{
    $v=$_POST[$field]??null;
    nt_assert(in_array($v,['0','1'],true));
    return (int)$v;
}
function nt_members($id)
{
    return nt_query('SELECT usr_uid FROM emcore_notification_memberships WHERE group_id=? AND left_at IS NULL',$id)->fetchAll(PDO::FETCH_COLUMN);
}
function nt_group()
{
    $id=emcore_string('id',true,10);
    nt_assert(ctype_digit($id));
    $title=emcore_string('title',true,100);
    $active=nt_bit('is_active');
    $members=json_decode(emcore_string('members',true,200000),true);
    nt_assert(is_array($members) && array_is_list($members));
    $before=null;
    $old=[];
    if ($id!=='0') {
        $before=nt_query('SELECT * FROM emcore_notification_groups WHERE id=?',$id)->fetch();
        nt_assert($before,'گروه یافت نشد',404);
        $old=nt_members($id);
        $before['members']=$old;
    }
    foreach ($members as $user) nt_assert(nt_active($user) || in_array($user,$old,true),'عضو غیرفعال یا نامعتبر است');
    $members=array_values(array_unique($members));
    if ($before) {
        nt_query('UPDATE emcore_notification_groups SET title=?,is_active=? WHERE id=?',$title,$active,$id);
    } else {
        nt_query('INSERT INTO emcore_notification_groups(title,is_active) VALUES(?,?)',$title,$active);
        $id=emcore_db()->lastInsertId();
    }
    foreach (array_diff($old,$members) as $uid)
        nt_query('UPDATE emcore_notification_memberships SET left_at=UTC_TIMESTAMP() WHERE group_id=? AND usr_uid=? AND left_at IS NULL',$id,$uid);
    foreach (array_diff($members,$old) as $uid)
        nt_query('INSERT INTO emcore_notification_memberships(group_id,usr_uid,joined_at) VALUES(?,?,UTC_TIMESTAMP())',$id,$uid);
    emcore_audit(NT_MODULE,$before?'update':'create','group',$id,$before,
        ['title'=>$title,'is_active'=>$active,'members'=>$members]);
}

function nt_change($action,$actor)
{
    if ($action==='group') { nt_group(); return; }
    $uid=emcore_string('uid',true,32);
    nt_assert(preg_match('/^[a-zA-Z0-9]{32}$/D',$uid));
    if ($action==='files') {
        $upload=nt_bit('upload');
        $receive=nt_bit('receive');
        nt_assert(nt_active($uid) || !($upload||$receive));
        $old=nt_query('SELECT * FROM emcore_notification_file_rights WHERE usr_uid=?',$uid)->fetch();
        nt_query('REPLACE INTO emcore_notification_file_rights VALUES(?,?,?)',$uid,$upload,$receive);
        emcore_audit(NT_MODULE,'permission_update','files',$uid,$old?:null,compact('upload','receive'));
    } elseif ($action==='grant') {
        $module=emcore_string('module',true,64);
        $type=emcore_string('type',true,5);
        $target=emcore_string('target',true,32);
        nt_assert(in_array($type,['group','user'],true));
        $key=[$uid,$module,$type,$target];
        $bits=[nt_bit('send'),nt_bit('transfer'),nt_bit('collaborate')];
        $where='WHERE usr_uid=? AND module_key=? AND target_type=? AND target_id=?';
        $old=nt_query("SELECT * FROM emcore_notification_grants $where",...$key)->fetch();
        if (array_sum($bits)) {
            nt_assert(nt_active($uid) && nt_query('SELECT 1 FROM emcore_modules WHERE module_key=? AND is_active=1',$module)->fetchColumn());
            nt_assert($type==='user'?nt_active($target):preg_match('/^[1-9][0-9]*$/D',$target)
                && nt_query('SELECT 1 FROM emcore_notification_groups WHERE id=? AND is_active=1',$target)->fetchColumn());
            nt_query('REPLACE INTO emcore_notification_grants VALUES(?,?,?,?,?,?,?)',...array_merge($key,$bits));
        } else {
            nt_assert($old,'مجوزی برای حذف وجود ندارد',404);
            nt_query("DELETE FROM emcore_notification_grants $where",...$key);
        }
        $after=nt_query("SELECT * FROM emcore_notification_grants $where",...$key)->fetch();
        emcore_audit(NT_MODULE,'permission_update','grant',$uid,$old?:null,$after?:null);
    } else {
        $request=emcore_string('request_id',true,32);
        nt_assert(preg_match('/^[a-f0-9]{32}$/D',$request));
        $prior=nt_query('SELECT * FROM emcore_notification_tests WHERE request_id=?',$request)->fetch();
        if ($prior) {
            nt_assert($prior['actor_uid']===$actor && $prior['usr_uid']===$uid,'درخواست تکراری نامعتبر',409);
            return;
        }
        $version=nt_query('SELECT version_id FROM emcore_bale_links WHERE usr_uid=? FOR UPDATE',$uid)->fetchColumn();
        nt_assert(nt_active($uid) && $version,'حساب فعال متصل پیدا نشد');
        nt_assert(!nt_query('SELECT 1 FROM emcore_notification_tests WHERE usr_uid=? AND created_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 60 SECOND)',$uid)->fetchColumn(),
            'برای ارسال مجدد به این کاربر یک دقیقه صبر کنید',429);
        nt_query('INSERT INTO emcore_notification_tests(request_id,actor_uid,usr_uid,link_version,created_at) VALUES(?,?,?,?,UTC_TIMESTAMP())',
            $request,$actor,$uid,$version);
        emcore_audit(NT_MODULE,'create','test',$request,null,['recipient'=>$uid]);
    }
}

$action=emcore_action(['list','group','files','grant','test','history']);
$actor=emcore_require_permission(NT_MODULE,'read')['USR_UID'];
$db=emcore_db();
$db->beginTransaction();
try {
    nt_assert(nt_query('SELECT is_active FROM emcore_modules WHERE module_key=?',NT_MODULE)->fetchColumn(),'ماژول غیرفعال است',403);
    if ($action==='history') {
        $cursor=emcore_string('before',false,20)?:PHP_INT_MAX;
        $rows=nt_query("SELECT id,actor_usr_uid,entity_type,entity_id,action,before_data,after_data,created_at
            FROM emcore_audit_log WHERE module_key=? AND id<? ORDER BY id DESC LIMIT 50",NT_MODULE,$cursor)->fetchAll();
        $db->commit();
        emcore_json(['success'=>true,'data'=>$rows]);
    }
    if ($action!=='list') {
        emcore_require_csrf();
        emcore_require_permission(NT_MODULE,'update');
        $revision=nt_query('SELECT rev FROM emcore_notification_revision WHERE id=1 FOR UPDATE')->fetchColumn();
        if ($action!=='test') nt_assert((string)$revision===emcore_string('rev',true,20),'اطلاعات تغییر کرده است. تازه‌سازی کنید.',409);
        nt_change($action,$actor);
        if ($action!=='test') nt_query('UPDATE emcore_notification_revision SET rev=rev+1 WHERE id=1');
    }
    $data=['rev'=>nt_query('SELECT rev FROM emcore_notification_revision WHERE id=1')->fetchColumn(),
        'users'=>nt_query("SELECT u.USR_UID uid,u.USR_USERNAME username,CONCAT_WS(' ',u.USR_FIRSTNAME,u.USR_LASTNAME) label,
            l.display_name,l.verified_at,f.can_upload,f.can_receive
            FROM USERS u LEFT JOIN emcore_bale_links l ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=l.usr_uid
            LEFT JOIN emcore_notification_file_rights f ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=f.usr_uid
            WHERE u.USR_STATUS='ACTIVE' ORDER BY u.USR_LASTNAME,u.USR_FIRSTNAME")->fetchAll(),
        'modules'=>nt_query('SELECT module_key,name_fa FROM emcore_modules WHERE is_active=1 ORDER BY sort_order')->fetchAll(),
        'groups'=>nt_query('SELECT * FROM emcore_notification_groups ORDER BY title')->fetchAll(),
        'members'=>nt_query('SELECT group_id,usr_uid,joined_at FROM emcore_notification_memberships WHERE left_at IS NULL')->fetchAll(),
        'grants'=>nt_query('SELECT * FROM emcore_notification_grants')->fetchAll(),
        'tests'=>nt_query('SELECT usr_uid,actor_uid,state,created_at,processed_at FROM emcore_notification_tests ORDER BY created_at DESC LIMIT 100')->fetchAll()];
    $db->commit();
    emcore_json(['success'=>true,'data'=>$data,'csrf_token'=>emcore_csrf_token(),'permissions'=>emcore_module_permissions(NT_MODULE)]);
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    if ($e instanceof PDOException && $e->getCode()==='23000') throw new EmcoreHttpException(409,'نام گروه یا درخواست تکراری است');
    throw $e;
}
