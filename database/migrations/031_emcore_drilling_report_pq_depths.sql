-- Add the optional PQ interval to daily drilling reports on MySQL 8.
-- Checking the constraint makes the atomic ALTER safe to run again.
SET @emcore_drilling_pq_ddl = IF(
    EXISTS (
        SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'emcore_drilling_reports'
          AND CONSTRAINT_NAME = 'chk_emcore_drilling_report_pq_depths'
    ),
    'DO 0',
    'ALTER TABLE emcore_drilling_reports
     ADD COLUMN pq_start_depth DECIMAL(12,2) DEFAULT NULL,
     ADD COLUMN pq_end_depth DECIMAL(12,2) DEFAULT NULL,
     ADD CONSTRAINT chk_emcore_drilling_report_pq_depths CHECK (
         (pq_start_depth IS NULL AND pq_end_depth IS NULL)
         OR (pq_start_depth IS NOT NULL AND pq_end_depth IS NOT NULL
             AND pq_start_depth >= 0 AND pq_end_depth >= pq_start_depth)
     )'
);
PREPARE emcore_drilling_pq_stmt FROM @emcore_drilling_pq_ddl;
EXECUTE emcore_drilling_pq_stmt;
DEALLOCATE PREPARE emcore_drilling_pq_stmt;
