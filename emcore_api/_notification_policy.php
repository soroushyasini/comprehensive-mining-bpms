<?php
require_once __DIR__.'/_bootstrap.php';

function nt_query($sql,...$params)
{
    $q=emcore_db()->prepare($sql);
    $q->execute($params);
    return $q;
}

function nt_active($uid)
{
    return is_string($uid) && preg_match('/^[a-zA-Z0-9]{32}$/D',$uid)
        && nt_query("SELECT USR_UID FROM USERS WHERE USR_UID=? AND USR_STATUS='ACTIVE'",$uid)->fetchColumn()===$uid;
}

// Caller must separately enforce source record visibility and file classification.
function nt_recipients($actor,$module,$type,$id,$operation)
{
    $column=['send'=>'can_send','transfer'=>'can_transfer','collaborate'=>'can_collaborate'][$operation]??null;
    if (!$column || !nt_active($actor) || !in_array($type,['user','group'],true)) return [];
    $allowed=nt_query("SELECT 1 FROM emcore_notification_grants g JOIN emcore_modules m ON m.module_key=g.module_key
        WHERE m.is_active=1 AND g.usr_uid=? AND g.module_key=? AND g.target_type=? AND g.target_id=? AND g.$column=1",
        $actor,$module,$type,$id)->fetchColumn();
    if (!$allowed) return [];
    if ($type==='user') return nt_active($id)?[$id]:[];
    return nt_query("SELECT p.usr_uid FROM emcore_notification_memberships p
        JOIN emcore_notification_groups g ON g.id=p.group_id
        JOIN USERS u ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=p.usr_uid
        WHERE p.group_id=? AND g.is_active=1 AND p.left_at IS NULL AND u.USR_STATUS='ACTIVE'",$id)->fetchAll(PDO::FETCH_COLUMN);
}

function nt_file_allowed($uid,$direction,$level)
{
    if (!nt_active($uid) || !in_array($level,['normal','internal'],true)) return false;
    $column=['upload'=>'can_upload','receive'=>'can_receive'][$direction]??null;
    if (!$column || ($direction==='receive' && $level!=='normal')) return false;
    return (bool)nt_query("SELECT $column FROM emcore_notification_file_rights WHERE usr_uid=?",$uid)->fetchColumn();
}

function nt_claim_test()
{
    $job=nt_query("SELECT * FROM emcore_notification_tests WHERE state='pending' ORDER BY created_at LIMIT 1 FOR UPDATE")->fetch();
    if (!$job) return false;
    $chat=nt_query("SELECT l.chat_id FROM emcore_bale_links l
        JOIN emcore_user_permissions p ON p.usr_uid=? AND p.module_key='notification_admin'
        JOIN emcore_modules m ON m.module_key=p.module_key
        WHERE l.usr_uid=? AND l.version_id=? AND m.is_active=1 AND p.can_read=1 AND p.can_update=1
        AND l.verified_at IS NOT NULL FOR UPDATE",$job['actor_uid'],$job['usr_uid'],$job['link_version'])->fetchColumn();
    $ok=$chat && nt_active($job['actor_uid']) && nt_active($job['usr_uid'])
        && strtotime($job['created_at'].' UTC')>=time()-900;
    nt_query("UPDATE emcore_notification_tests SET state=?,processed_at=UTC_TIMESTAMP() WHERE request_id=?",
        $ok?'unknown':'cancelled',$job['request_id']);
    return $ok?['chat_id'=>$chat,'version_id'=>$job['request_id'],'kind'=>'admin_test']:false;
}
