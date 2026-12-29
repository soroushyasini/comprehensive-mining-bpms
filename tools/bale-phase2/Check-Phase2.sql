SELECT DATABASE() AS selected_database,VERSION() AS version;
SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
AND (TABLE_NAME LIKE 'emcore_notification_%' OR TABLE_NAME LIKE 'emcore_bale_%');
SELECT module_key,is_active FROM emcore_modules WHERE module_key='notification_admin';
SELECT u.USR_USERNAME,p.module_key,p.can_read,p.can_update FROM emcore_user_permissions p
JOIN USERS u ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=p.usr_uid
WHERE p.module_key IN ('authorization','notification_admin') AND p.can_update=1 AND u.USR_STATUS='ACTIVE';
