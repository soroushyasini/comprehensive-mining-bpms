-- Phase 4. Existing rules remain notification-only.
CREATE TABLE emcore_followups (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 occurrence_id BIGINT UNSIGNED NOT NULL,
 parent_id BIGINT UNSIGNED NULL,
 owner_uid CHAR(32) NOT NULL,
 module_key VARCHAR(64) NOT NULL,
 mode VARCHAR(8) NOT NULL,
 review TINYINT NOT NULL,
 state VARCHAR(16) NOT NULL DEFAULT 'open',
 round_no INT NOT NULL DEFAULT 1,
 rev INT NOT NULL DEFAULT 1,
 check_at DATETIME NULL,
 KEY check_access(state,check_at),
 FOREIGN KEY(occurrence_id) REFERENCES emcore_reminder_occurrences(id),
 FOREIGN KEY(parent_id) REFERENCES emcore_followups(id),
 KEY owner_tasks(owner_uid,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_followup_people (
 task_id BIGINT UNSIGNED NOT NULL,
 usr_uid CHAR(32) NOT NULL,
 grantor CHAR(32) NOT NULL,
 targets TEXT NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'assigned',
 lost TINYINT NOT NULL DEFAULT 0,
 PRIMARY KEY(task_id,usr_uid), KEY inbox(usr_uid,task_id),
 FOREIGN KEY(task_id) REFERENCES emcore_followups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_followup_events (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 task_id BIGINT UNSIGNED NOT NULL,
 actor CHAR(32) NOT NULL,
 channel VARCHAR(12) NOT NULL,
 verb VARCHAR(24) NOT NULL,
 round_no INT NOT NULL,
 before_state VARCHAR(16) NOT NULL,
 after_state VARCHAR(16) NOT NULL,
 note TEXT NOT NULL,
 stamp DATETIME(6) NOT NULL,
 request_key VARCHAR(64) NULL,
 fingerprint CHAR(64) NULL,
 level VARCHAR(16) NULL,
 ext VARCHAR(8) NULL,
 attachment MEDIUMBLOB NULL,
 UNIQUE KEY replay(actor,request_key),
 FOREIGN KEY(task_id) REFERENCES emcore_followups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_followup_jobs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 task_id BIGINT UNSIGNED NOT NULL,
 usr_uid CHAR(32) NOT NULL,
 reason VARCHAR(24) NOT NULL,
 due_at DATETIME NOT NULL,
 state VARCHAR(16) NOT NULL DEFAULT 'pending',
 attempt CHAR(32) UNIQUE,
 attempts INT NOT NULL DEFAULT 0,
 updated_at DATETIME NOT NULL,
 KEY ready(state,due_at),
 FOREIGN KEY(task_id) REFERENCES emcore_followups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_followup_buttons (
 token CHAR(24) PRIMARY KEY,
 task_id BIGINT UNSIGNED NOT NULL,
 link_version CHAR(32) NOT NULL,
 rev INT NOT NULL,
 params TEXT NOT NULL,
 prompt CHAR(24) NULL,
 KEY by_prompt(prompt),
 expires DATETIME NOT NULL,
 KEY expiry(expires),
 FOREIGN KEY(task_id) REFERENCES emcore_followups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
