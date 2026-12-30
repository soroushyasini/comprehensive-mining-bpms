-- Phase 4 recovery ONLY, in the same schema where phase 3 is installed.
-- Execute this entire file. Existing tables are never replaced or altered.
SELECT DATABASE() AS selected_database;
-- Phase 4. Existing rules remain notification-only.
CREATE TABLE IF NOT EXISTS emcore_followups (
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

CREATE TABLE IF NOT EXISTS emcore_followup_people (
 task_id BIGINT UNSIGNED NOT NULL,
 usr_uid CHAR(32) NOT NULL,
 grantor CHAR(32) NOT NULL,
 targets TEXT NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'assigned',
 lost TINYINT NOT NULL DEFAULT 0,
 PRIMARY KEY(task_id,usr_uid), KEY inbox(usr_uid,task_id),
 FOREIGN KEY(task_id) REFERENCES emcore_followups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS emcore_followup_events (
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

CREATE TABLE IF NOT EXISTS emcore_followup_jobs (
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

CREATE TABLE IF NOT EXISTS emcore_followup_buttons (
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

-- Check column names, order, types, nullability, identity, primary and foreign keys,
-- critical unique keys, storage engine and collation. Display widths vary by server.
SELECT e.tbl AS table_name,
 CASE WHEN t.table_name IS NULL THEN 'MISSING'
      WHEN t.engine <> 'InnoDB' OR t.table_type <> 'BASE TABLE' OR t.table_collation <> 'utf8mb4_unicode_ci' THEN 'CHECK TABLE'
      WHEN NOT (c.cols <=> e.cols) THEN 'CHECK COLUMNS'
      WHEN NOT (k.pk <=> e.pk) THEN 'CHECK PRIMARY KEY'
      WHEN NOT (f.fk <=> e.fk) THEN 'CHECK FOREIGN KEYS'
      WHEN e.tbl='emcore_followup_events' AND NOT EXISTS (
        SELECT 1 FROM information_schema.statistics s WHERE s.table_schema=DATABASE() AND s.table_name=e.tbl AND s.non_unique=0
        GROUP BY s.index_name HAVING GROUP_CONCAT(s.column_name ORDER BY s.seq_in_index)='actor,request_key') THEN 'CHECK REPLAY KEY'
      WHEN e.tbl='emcore_followup_jobs' AND NOT EXISTS (
        SELECT 1 FROM information_schema.statistics s WHERE s.table_schema=DATABASE() AND s.table_name=e.tbl AND s.non_unique=0
        GROUP BY s.index_name HAVING GROUP_CONCAT(s.column_name ORDER BY s.seq_in_index)='attempt') THEN 'CHECK ATTEMPT KEY'
      ELSE 'OK' END AS phase4_status
FROM (
 SELECT 'emcore_followups' AS tbl, 'id:bigint unsigned!+,occurrence_id:bigint unsigned!,parent_id:bigint unsigned?,owner_uid:char(32)!,module_key:varchar(64)!,mode:varchar(8)!,review:tinyint!,state:varchar(16)!,round_no:int!,rev:int!,check_at:datetime?' AS cols, 'id' AS pk, 'occurrence_id:emcore_reminder_occurrences.id,parent_id:emcore_followups.id' AS fk
 UNION ALL
 SELECT 'emcore_followup_people' AS tbl, 'task_id:bigint unsigned!,usr_uid:char(32)!,grantor:char(32)!,targets:text!,status:varchar(16)!,lost:tinyint!' AS cols, 'task_id,usr_uid' AS pk, 'task_id:emcore_followups.id' AS fk
 UNION ALL
 SELECT 'emcore_followup_events' AS tbl, 'id:bigint unsigned!+,task_id:bigint unsigned!,actor:char(32)!,channel:varchar(12)!,verb:varchar(24)!,round_no:int!,before_state:varchar(16)!,after_state:varchar(16)!,note:text!,stamp:datetime(6)!,request_key:varchar(64)?,fingerprint:char(64)?,level:varchar(16)?,ext:varchar(8)?,attachment:mediumblob?' AS cols, 'id' AS pk, 'task_id:emcore_followups.id' AS fk
 UNION ALL
 SELECT 'emcore_followup_jobs' AS tbl, 'id:bigint unsigned!+,task_id:bigint unsigned!,usr_uid:char(32)!,reason:varchar(24)!,due_at:datetime!,state:varchar(16)!,attempt:char(32)?,attempts:int!,updated_at:datetime!' AS cols, 'id' AS pk, 'task_id:emcore_followups.id' AS fk
 UNION ALL
 SELECT 'emcore_followup_buttons' AS tbl, 'token:char(24)!,task_id:bigint unsigned!,link_version:char(32)!,rev:int!,params:text!,prompt:char(24)?,expires:datetime!' AS cols, 'token' AS pk, 'task_id:emcore_followups.id' AS fk
) e
LEFT JOIN information_schema.tables t ON t.table_schema=DATABASE() AND t.table_name=e.tbl
LEFT JOIN (
 SELECT table_name, GROUP_CONCAT(CONCAT(column_name,':',
   CASE WHEN data_type IN ('int','bigint','tinyint') THEN CONCAT(data_type,IF(column_type LIKE '%unsigned%',' unsigned',''))
        ELSE LOWER(column_type) END,
   IF(is_nullable='NO','!','?'),IF(extra LIKE '%auto_increment%','+','')) ORDER BY ordinal_position) AS cols
 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name LIKE 'emcore_followup%' GROUP BY table_name
) c ON c.table_name=e.tbl
LEFT JOIN (
 SELECT table_name,GROUP_CONCAT(column_name ORDER BY seq_in_index) AS pk
 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name LIKE 'emcore_followup%' AND index_name='PRIMARY' GROUP BY table_name
) k ON k.table_name=e.tbl
LEFT JOIN (
 SELECT table_name,GROUP_CONCAT(CONCAT(column_name,':',referenced_table_name,'.',referenced_column_name) ORDER BY column_name) AS fk
 FROM information_schema.key_column_usage WHERE table_schema=DATABASE() AND table_name LIKE 'emcore_followup%' AND referenced_table_schema=DATABASE() GROUP BY table_name
) f ON f.table_name=e.tbl
ORDER BY e.tbl;
