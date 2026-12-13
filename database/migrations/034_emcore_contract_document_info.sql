CREATE TABLE IF NOT EXISTS emcore_contract_document_info (
    document_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    document_date_fa CHAR(10) DEFAULT NULL,
    automation_letter_id BIGINT UNSIGNED DEFAULT NULL,
    KEY contract_document_letter_lookup (automation_letter_id, document_id),
    CONSTRAINT fk_contract_document_info_document
        FOREIGN KEY (document_id) REFERENCES emcore_contract_documents(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
