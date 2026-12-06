-- Requires emcore_mines (id INT UNSIGNED) and the existing mines permissions.
CREATE TABLE IF NOT EXISTS emcore_mine_permits (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    mine_id INT UNSIGNED NOT NULL,
    permit_type ENUM('exploration_license','discovery_certificate','exploitation_license') NOT NULL,
    cadastre_code VARCHAR(50) NOT NULL,
    license_number VARCHAR(50) NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    storage_path VARCHAR(500) NOT NULL,
    mime_type VARCHAR(32) NOT NULL,
    file_size BIGINT UNSIGNED NOT NULL,
    sha256 CHAR(64) NOT NULL,
    uploaded_by_usr_uid CHAR(32) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_mine_permit_image (mine_id,permit_type,cadastre_code,license_number,sha256),
    KEY idx_mine_permit_list (mine_id,id),
    FOREIGN KEY (mine_id) REFERENCES emcore_mines(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
