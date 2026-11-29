-- Apply after 024 and 025. Existing contracts remain independent until linked.
CREATE TABLE IF NOT EXISTS emcore_contract_parents (
    child_id BIGINT UNSIGNED PRIMARY KEY,
    parent_id BIGINT UNSIGNED NOT NULL,
    KEY (parent_id,child_id),
    FOREIGN KEY (child_id) REFERENCES emcore_contracts(id),
    FOREIGN KEY (parent_id) REFERENCES emcore_contracts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS emcore_contract_statements (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    contract_id BIGINT UNSIGNED NOT NULL,
    number VARCHAR(100) NOT NULL,
    number_key VARBINARY(400) NOT NULL,
    title VARCHAR(250) DEFAULT NULL,
    period_from_fa CHAR(10) DEFAULT NULL,
    period_from_on DATE DEFAULT NULL,
    period_to_fa CHAR(10) DEFAULT NULL,
    period_to_on DATE DEFAULT NULL,
    amount DECIMAL(24,4) DEFAULT NULL,
    currency VARCHAR(12) DEFAULT NULL,
    lock_version INT UNSIGNED NOT NULL DEFAULT 1,
    created_by CHAR(32) NOT NULL,
    updated_by CHAR(32) NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY (contract_id,number_key),
    KEY (contract_id,id),
    FOREIGN KEY (contract_id) REFERENCES emcore_contracts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS emcore_contract_statement_events (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    statement_id BIGINT UNSIGNED NOT NULL,
    kind VARCHAR(24) NOT NULL,
    outcome VARCHAR(24) DEFAULT NULL,
    happened_fa CHAR(10) NOT NULL,
    happened_on DATE NOT NULL,
    notes TEXT DEFAULT NULL,
    version_id BIGINT UNSIGNED DEFAULT NULL,
    automation_letter_id BIGINT UNSIGNED DEFAULT NULL,
    created_by CHAR(32) NOT NULL,
    created_at DATETIME NOT NULL,
    KEY (statement_id,happened_on,id),
    KEY (version_id),
    FOREIGN KEY (statement_id) REFERENCES emcore_contract_statements(id),
    FOREIGN KEY (version_id) REFERENCES emcore_contract_versions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS emcore_contract_letters (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    contract_id BIGINT UNSIGNED NOT NULL,
    automation_letter_id BIGINT UNSIGNED NOT NULL,
    created_by CHAR(32) NOT NULL,
    created_at DATETIME NOT NULL,
    removed_by CHAR(32) DEFAULT NULL,
    removed_at DATETIME DEFAULT NULL,
    UNIQUE KEY (contract_id,automation_letter_id),
    KEY (contract_id,removed_at,id),
    FOREIGN KEY (contract_id) REFERENCES emcore_contracts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
