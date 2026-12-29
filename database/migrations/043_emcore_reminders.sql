-- Phase 3. Requires 041 and 042. Apply once, before the service endpoint.
CREATE TABLE emcore_reminder_templates (
 id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
 title VARCHAR(100) NOT NULL UNIQUE,
 definition TEXT NOT NULL,
 revision INT UNSIGNED NOT NULL DEFAULT 1,
 enabled TINYINT NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_reminders (
 id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
 owner_uid CHAR(32) NOT NULL,
 request_id CHAR(32) NOT NULL,
 request_hash CHAR(64) NOT NULL,
 title VARCHAR(240) NOT NULL,
 rule_json TEXT NOT NULL,
 source_action BIGINT UNSIGNED NULL,
 template_id INT UNSIGNED NULL,
 revision INT UNSIGNED NOT NULL DEFAULT 1,
 next_no INT UNSIGNED NOT NULL DEFAULT 0,
 next_at DATETIME NULL,
 state VARCHAR(16) NOT NULL DEFAULT 'active',
 created_at DATETIME NOT NULL,
 UNIQUE KEY replay(owner_uid,request_id),
 KEY due(state,next_at), KEY source_sync(source_action,state),
 FOREIGN KEY(template_id) REFERENCES emcore_reminder_templates(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_reminder_occurrences (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
 reminder_id INT UNSIGNED NOT NULL,
 revision INT UNSIGNED NOT NULL,
 seq_no INT UNSIGNED NOT NULL,
 due_at DATETIME NOT NULL,
 title VARCHAR(240) NOT NULL,
 closed_at DATETIME NULL,
 UNIQUE KEY once_only(reminder_id,revision,seq_no),
 FOREIGN KEY(reminder_id) REFERENCES emcore_reminders(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_reminder_deliveries (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
 occurrence_id BIGINT UNSIGNED NOT NULL,
 usr_uid CHAR(32) NOT NULL,
 stage TINYINT UNSIGNED NOT NULL,
 scheduled_at DATETIME NOT NULL,
 available_at DATETIME NOT NULL,
 state VARCHAR(16) NOT NULL DEFAULT 'pending',
 attempt CHAR(32) NULL UNIQUE,
 attempts INT NOT NULL DEFAULT 0,
 updated_at DATETIME NOT NULL,
 UNIQUE KEY recipient_stage(occurrence_id,usr_uid,stage),
 KEY ready(state,available_at), KEY inbox(usr_uid,scheduled_at),
 FOREIGN KEY(occurrence_id) REFERENCES emcore_reminder_occurrences(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_reminder_attempts (
 token CHAR(32) PRIMARY KEY,
 delivery_id BIGINT UNSIGNED NOT NULL,
 started_at DATETIME NOT NULL,
 finished_at DATETIME NULL,
 result VARCHAR(16) NOT NULL,
 FOREIGN KEY(delivery_id) REFERENCES emcore_reminder_deliveries(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO emcore_modules(module_key,name_fa,name_en,sort_order)
 VALUES('reminders','یادآوری‌های من','Reminders',191);
INSERT INTO emcore_user_permissions(usr_uid,module_key,can_read,can_create,can_update,granted_by)
 SELECT USR_UID,'reminders',1,1,1,USR_UID FROM USERS WHERE USR_STATUS='ACTIVE';
