<?php

// Copy to emcore_config.php (kept out of Git), or set equivalent environment
// variables in the PHP runtime.
return [
    'db_dsn' => 'mysql:host=127.0.0.1;port=3306;dbname=wf_pishro;charset=utf8mb4',
    'db_user' => 'emcore_app',
    'db_password' => 'replace-with-a-secret',
    // Must exist, be writable by PHP, and remain outside every web-served directory.
    'trade_storage_root' => 'C:\\pmlearning\\emcore-private\\trade-documents',
    'trade_max_upload_bytes' => 52428800,
    'procurement_storage_root' => 'C:\\pmlearning\\emcore-private\\procurement-notices',
    'procurement_max_upload_bytes' => 52428800,
    'minutes_storage_root' => 'C:\\pmlearning\\emcore-private\\meeting-minutes',
    'minutes_max_upload_bytes' => 52428800,
    'business_cards_storage_root' => 'C:\\pmlearning\\emcore-private\\business-cards',
    'business_cards_max_upload_bytes' => 10485760,
    'mine_history_storage_root' => 'C:\\pmlearning\\emcore-private\\mine-history',
    'mine_history_max_upload_bytes' => 20971520,
    'contracts_storage_root' => 'C:\\pmlearning\\emcore-private\\contracts',
    // Read-only correspondence suggestions from the same workflow database.
    'contracts_automation_enabled' => false,
    'drilling_image_storage_root' => 'C:\\pmlearning\\emcore-private\\drilling-images',
    // In-panel review/follow-up. Apply 012 and 017, then initialize participants.
    // Authentication still uses the existing session; no native process is needed.
    'procurement_workflow_enabled' => false,
    // Temporary delegation to the configured operator; keep false for manager approval.
    'procurement_workflow_operator_managed' => false,
    'procurement_workflow_operator' => '',
    'procurement_workflow_manager' => '',
    // Allow the configured operator to save a local copy of their visible notices.
    'procurement_backup_enabled' => false,
];
