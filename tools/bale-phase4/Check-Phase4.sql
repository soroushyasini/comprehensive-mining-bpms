-- Read only. Before install expect 14 existing tables, after expect 19.
SELECT DATABASE() selected_database,VERSION() database_version,UTC_TIMESTAMP() utc_now;
SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
AND (TABLE_NAME LIKE 'emcore_bale_%' OR TABLE_NAME LIKE 'emcore_notification_%'
OR TABLE_NAME LIKE 'emcore_reminder%' OR TABLE_NAME LIKE 'emcore_followup%') ORDER BY TABLE_NAME;
SELECT module_key,is_active FROM emcore_modules WHERE module_key IN ('contracts','reminders','notification_admin');
SELECT module_key,COUNT(*) AS readers FROM emcore_user_permissions
 WHERE module_key IN ('reminders','notification_admin') AND can_read=1 GROUP BY module_key;
SELECT COUNT(*) AS active_users FROM USERS WHERE USR_STATUS='ACTIVE';
