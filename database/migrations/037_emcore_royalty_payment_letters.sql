-- Requires 036 and the existing mines table. Only local payment links are stored.
CREATE TABLE IF NOT EXISTS emcore_royalty_payment_letters (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    mine_id INT UNSIGNED NOT NULL,
    letter_id BIGINT UNSIGNED NOT NULL,
    description VARCHAR(5000) NOT NULL,
    created_by_usr_uid CHAR(32) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by_usr_uid CHAR(32) DEFAULT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    lock_version INT UNSIGNED NOT NULL DEFAULT 1,
    UNIQUE KEY uq_royalty_payment_letter (mine_id, letter_id),
    FOREIGN KEY (mine_id) REFERENCES emcore_mines(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
