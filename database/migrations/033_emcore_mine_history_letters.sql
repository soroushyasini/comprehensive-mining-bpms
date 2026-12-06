-- Requires migration 019. Automation letters are referenced by their stable IDs.
CREATE TABLE IF NOT EXISTS emcore_mine_history_letters (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    history_id BIGINT UNSIGNED NOT NULL,
    automation_letter_id BIGINT UNSIGNED NOT NULL,
    created_by_usr_uid CHAR(32) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    removed_by_usr_uid CHAR(32) DEFAULT NULL,
    removed_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_mine_history_letter (history_id, automation_letter_id),
    KEY idx_mine_history_active_letters (history_id, removed_at, id),
    FOREIGN KEY (history_id) REFERENCES emcore_mine_history(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
