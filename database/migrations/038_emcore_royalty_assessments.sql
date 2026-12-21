-- Requires 036 and the existing mines table. Monetary values are integer rials.
CREATE TABLE IF NOT EXISTS emcore_royalty_assessments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    mine_id INT UNSIGNED NOT NULL,
    performance_year SMALLINT UNSIGNED NOT NULL,
    period_start_fa CHAR(10) DEFAULT NULL,
    period_end_fa CHAR(10) DEFAULT NULL,
    notice_number VARCHAR(100) DEFAULT NULL,
    notice_date_fa CHAR(10) DEFAULT NULL,
    royalty_amount DECIMAL(20,0) UNSIGNED NOT NULL,
    prior_debt DECIMAL(20,0) DEFAULT NULL,
    announced_balance DECIMAL(20,0) DEFAULT NULL,
    letter_id BIGINT UNSIGNED DEFAULT NULL,
    created_by_usr_uid CHAR(32) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by_usr_uid CHAR(32) DEFAULT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    lock_version INT UNSIGNED NOT NULL DEFAULT 1,
    UNIQUE KEY uq_royalty_assessment_year (mine_id, performance_year),
    FOREIGN KEY (mine_id) REFERENCES emcore_mines(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS emcore_royalty_assessment_details (
    assessment_id BIGINT UNSIGNED NOT NULL,
    sort_order SMALLINT UNSIGNED NOT NULL,
    mineral_name VARCHAR(150) NOT NULL,
    mineral_type VARCHAR(150) DEFAULT NULL,
    nominal_extraction DECIMAL(18,3) UNSIGNED DEFAULT NULL,
    actual_extraction DECIMAL(18,3) UNSIGNED DEFAULT NULL,
    considered_extraction DECIMAL(18,3) UNSIGNED DEFAULT NULL,
    over_extraction DECIMAL(18,3) UNSIGNED DEFAULT NULL,
    over_extraction_damage DECIMAL(20,0) UNSIGNED DEFAULT NULL,
    actual_five_months DECIMAL(18,3) UNSIGNED DEFAULT NULL,
    base_price DECIMAL(20,0) UNSIGNED DEFAULT NULL,
    royalty_amount DECIMAL(20,0) UNSIGNED DEFAULT NULL,
    PRIMARY KEY (assessment_id, sort_order),
    FOREIGN KEY (assessment_id) REFERENCES emcore_royalty_assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
