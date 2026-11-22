-- Requires emcore_drilling_reports (003). Existing reports may have no images.
CREATE TABLE IF NOT EXISTS emcore_drilling_report_images (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    report_id BIGINT UNSIGNED NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    stored_filename VARCHAR(40) NOT NULL,
    mime_type VARCHAR(32) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    sha256 CHAR(64) NOT NULL,
    created_by_usr_uid CHAR(32) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    UNIQUE KEY uq_drilling_image_storage (stored_filename),
    KEY idx_drilling_report_images_active (report_id, deleted_at, id),
    FOREIGN KEY (report_id) REFERENCES emcore_drilling_reports(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
