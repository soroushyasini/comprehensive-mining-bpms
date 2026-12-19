-- Shared, many-to-many links. Requires 010 and 024. No permission grants.
CREATE TABLE IF NOT EXISTS emcore_contract_procurement_links (
    contract_id BIGINT UNSIGNED NOT NULL,
    procurement_id BIGINT UNSIGNED NOT NULL,
    linked_by CHAR(32) NOT NULL,
    linked_at DATETIME NOT NULL,
    unlinked_by CHAR(32) DEFAULT NULL,
    unlinked_at DATETIME DEFAULT NULL,
    PRIMARY KEY (contract_id, procurement_id),
    KEY procurement_links (procurement_id, unlinked_at, contract_id),
    FOREIGN KEY (contract_id) REFERENCES emcore_contracts(id),
    FOREIGN KEY (procurement_id) REFERENCES emcore_procurement_notices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
