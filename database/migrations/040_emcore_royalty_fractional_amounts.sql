-- Requires 038 and 039. Preserve all 20 integer digits and allow six decimal places.
ALTER TABLE emcore_royalty_assessments
    MODIFY COLUMN royalty_amount DECIMAL(26,6) UNSIGNED NOT NULL,
    MODIFY COLUMN prior_debt DECIMAL(26,6) DEFAULT NULL,
    MODIFY COLUMN announced_balance DECIMAL(26,6) DEFAULT NULL;

ALTER TABLE emcore_royalty_assessment_details
    MODIFY COLUMN over_extraction_damage DECIMAL(26,6) UNSIGNED DEFAULT NULL,
    MODIFY COLUMN base_price DECIMAL(26,6) UNSIGNED DEFAULT NULL,
    MODIFY COLUMN royalty_amount DECIMAL(26,6) UNSIGNED DEFAULT NULL;

ALTER TABLE emcore_royalty_cadastre_snapshots
    MODIFY COLUMN notified_royalty_amount DECIMAL(26,6) DEFAULT NULL,
    MODIFY COLUMN extraction_damage DECIMAL(26,6) DEFAULT NULL,
    MODIFY COLUMN discount_amount DECIMAL(26,6) DEFAULT NULL,
    MODIFY COLUMN current_year_royalty DECIMAL(26,6) DEFAULT NULL,
    MODIFY COLUMN prior_years_debt DECIMAL(26,6) DEFAULT NULL,
    MODIFY COLUMN late_penalties DECIMAL(26,6) DEFAULT NULL,
    MODIFY COLUMN confirmed_payments DECIMAL(26,6) DEFAULT NULL,
    MODIFY COLUMN payable_balance DECIMAL(26,6) NOT NULL;
