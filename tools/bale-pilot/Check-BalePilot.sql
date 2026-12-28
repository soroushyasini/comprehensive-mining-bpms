-- Run before and after 041 on the EMCORE workspace database.
SELECT DATABASE() AS selected_database, VERSION() AS server_version;
SELECT TABLE_NAME, ENGINE, TABLE_COLLATION FROM information_schema.TABLES
WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN
('USERS','emcore_modules','emcore_audit_log','emcore_bale_pairs','emcore_bale_links','emcore_bale_updates')
ORDER BY TABLE_NAME;
SELECT CHARACTER_SET_NAME,COLLATION_NAME FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='USERS' AND COLUMN_NAME='USR_UID';
