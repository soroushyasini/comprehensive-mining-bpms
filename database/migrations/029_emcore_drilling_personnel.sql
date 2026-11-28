-- Apply after 001, 002 and 003, before the drilling personnel and reports APIs.
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS emcore_drilling_personnel (
    person_id INT UNSIGNED NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    removed_at DATETIME DEFAULT NULL,
    PRIMARY KEY (person_id),
    KEY idx_emcore_drilling_personnel_active (removed_at, person_id),
    CONSTRAINT fk_emcore_drilling_personnel_person
        FOREIGN KEY (person_id) REFERENCES emcore_persons (id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

START TRANSACTION;

INSERT INTO emcore_modules (module_key, name_fa, name_en, sort_order)
VALUES ('drilling_personnel', 'پرسنل حفاری', 'Drilling personnel', 121)
ON DUPLICATE KEY UPDATE module_key = emcore_modules.module_key;

INSERT IGNORE INTO emcore_user_permissions
    (usr_uid, module_key, can_create, can_read, can_update, can_delete, granted_by)
SELECT p.usr_uid, 'drilling_personnel', 1, 1, 0, 1, p.usr_uid
FROM emcore_user_permissions p
JOIN USERS u ON u.USR_UID = p.usr_uid AND u.USR_STATUS = 'ACTIVE'
WHERE p.module_key = 'authorization' AND p.can_update = 1;

-- Use the audit provenance of the reviewed drilling import. Existing memberships,
-- including removals, keep their state on rerun.
-- Compare the decimal ID as bytes. Audit and connection collations can differ.
INSERT INTO emcore_drilling_personnel (person_id)
SELECT DISTINCT p.id
FROM emcore_audit_log a
JOIN emcore_persons p ON CAST(CAST(p.id AS CHAR) AS BINARY) = CAST(a.entity_id AS BINARY)
WHERE a.module_key = 'persons' AND a.action = 'create' AND a.entity_type = 'person'
  AND JSON_UNQUOTE(JSON_EXTRACT(
      CASE WHEN JSON_VALID(a.metadata) THEN a.metadata ELSE NULL END, '$.source'
  )) IN ('drilling_crew_import_sql', 'drilling_crew_import')
ON DUPLICATE KEY UPDATE person_id = emcore_drilling_personnel.person_id;

COMMIT;
