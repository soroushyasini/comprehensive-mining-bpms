-- After 041. Independent notification groups. Run once.
CREATE TABLE emcore_notification_groups (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 title VARCHAR(100) NOT NULL UNIQUE,
 is_active TINYINT NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_notification_memberships (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 group_id INT UNSIGNED NOT NULL,
 usr_uid CHAR(32) NOT NULL,
 joined_at DATETIME NOT NULL,
 left_at DATETIME NULL,
 current_member TINYINT GENERATED ALWAYS AS (IF(left_at IS NULL,1,NULL)) STORED,
 UNIQUE KEY current_members(group_id,usr_uid,current_member),
 KEY by_user(usr_uid,left_at),
 FOREIGN KEY (group_id) REFERENCES emcore_notification_groups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_notification_grants (
 usr_uid CHAR(32) NOT NULL,
 module_key VARCHAR(64) NOT NULL,
 target_type ENUM('group','user') NOT NULL,
 target_id VARCHAR(32) NOT NULL,
 can_send TINYINT NOT NULL DEFAULT 0,
 can_transfer TINYINT NOT NULL DEFAULT 0,
 can_collaborate TINYINT NOT NULL DEFAULT 0,
 PRIMARY KEY(usr_uid,module_key,target_type,target_id),
 FOREIGN KEY (module_key) REFERENCES emcore_modules(module_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_notification_file_rights (
 usr_uid CHAR(32) PRIMARY KEY,
 can_upload TINYINT NOT NULL DEFAULT 0,
 can_receive TINYINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_notification_tests (
 request_id CHAR(32) PRIMARY KEY,
 actor_uid CHAR(32) NOT NULL,
 usr_uid CHAR(32) NOT NULL,
 link_version CHAR(32) NOT NULL,
 state ENUM('pending','unknown','sent','failed','cancelled') NOT NULL DEFAULT 'pending',
 created_at DATETIME NOT NULL,
 processed_at DATETIME NULL,
 KEY by_queue(state,created_at),
 KEY by_recipient(usr_uid,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_notification_revision (
 id TINYINT PRIMARY KEY, rev BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;
INSERT INTO emcore_notification_revision VALUES(1,1);
INSERT INTO emcore_modules(module_key,name_fa,name_en,sort_order)
 VALUES('notification_admin','مدیریت مرکز اعلان‌ها','Notification administration',190);
INSERT INTO emcore_user_permissions(usr_uid,module_key,can_read,can_update,granted_by)
 SELECT p.usr_uid,'notification_admin',1,1,p.usr_uid FROM emcore_user_permissions p
 JOIN USERS u ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=p.usr_uid
 WHERE p.module_key='authorization' AND p.can_update=1 AND u.USR_STATUS='ACTIVE';
