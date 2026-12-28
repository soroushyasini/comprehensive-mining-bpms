<?php
// Use only an empty disposable fixture database.
if (PHP_SAPI !== 'cli' || getenv('EMCORE_ROYALTIES_FIXTURE') !== '1'
    || !preg_match('/;dbname=emcore_royalties_fixture(?:;|$)/', getenv('EMCORE_DB_DSN'))) {
    exit(1);
}
$repo = dirname(__DIR__, 3);
$db = new PDO(getenv('EMCORE_DB_DSN'), getenv('EMCORE_DB_USER'), getenv('EMCORE_DB_PASSWORD'), [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);
if ($db->query('SHOW TABLES')->fetch()) {
    throw new RuntimeException('Fixture schema must be empty');
}
$db->exec("CREATE TABLE USERS (
    USR_UID CHAR(32) PRIMARY KEY, USR_USERNAME VARCHAR(100),
    USR_FIRSTNAME VARCHAR(100), USR_LASTNAME VARCHAR(100),
    USR_ROLE VARCHAR(32), USR_STATUS VARCHAR(16)
) ENGINE=InnoDB;
CREATE TABLE emcore_companies (id INT UNSIGNED PRIMARY KEY, name_fa VARCHAR(100), deleted_at DATETIME NULL) ENGINE=InnoDB;
CREATE TABLE emcore_persons (id INT UNSIGNED PRIMARY KEY, first_name VARCHAR(100), last_name VARCHAR(100), deleted_at DATETIME NULL) ENGINE=InnoDB;
CREATE TABLE emcore_mine_technical_managers (id INT PRIMARY KEY, mine_id INT UNSIGNED, deleted_at DATETIME NULL);
CREATE TABLE emcore_boreholes (id INT PRIMARY KEY, mine_id INT UNSIGNED, deleted_at DATETIME NULL);");
preg_match('/CREATE TABLE emcore_mines \([\s\S]+?;/u', file_get_contents($repo . '/EMCORE_dev_reference_addendum.md'), $match);
$db->exec($match[0]);
foreach (['editor', 'reader', 'mines_only', 'write_only', 'inactive', 'creator', 'updater', 'deleter'] as $index => $name) {
    $db->prepare('INSERT INTO USERS VALUES (?, ?, ?, ?, ?, ?)')->execute([
        str_repeat((string)($index + 1), 32), $name, $name, 'fixture', 'OPERATOR',
        $name === 'inactive' ? 'INACTIVE' : 'ACTIVE',
    ]);
}
$db->exec(file_get_contents($repo . '/database/migrations/001_emcore_authorization.sql'));
$migration = file_get_contents($repo . '/database/migrations/036_emcore_royalties_module.sql');
$db->exec($migration);
if ((int)$db->query("SELECT COUNT(*) FROM emcore_user_permissions WHERE module_key='royalties'")->fetchColumn() !== 0) {
    throw new RuntimeException('Migration granted permissions automatically');
}
$db->exec("INSERT INTO emcore_user_permissions (usr_uid,module_key,can_create,can_read,can_update,can_delete) VALUES
('11111111111111111111111111111111','royalties',1,1,1,1),
('22222222222222222222222222222222','royalties',0,1,0,0),
('33333333333333333333333333333333','mines',1,1,1,1),
('44444444444444444444444444444444','royalties',1,0,1,1),
('55555555555555555555555555555555','royalties',1,1,1,1),
('66666666666666666666666666666666','royalties',1,1,0,0),
('77777777777777777777777777777777','royalties',0,1,1,0),
('88888888888888888888888888888888','royalties',0,1,0,1)");
$db->exec($migration);
foreach (['002_emcore_audit_log.sql', '019_emcore_mine_history.sql', '032_emcore_mine_permits.sql',
    '037_emcore_royalty_payment_letters.sql', '037_emcore_royalty_payment_letters.sql',
    '038_emcore_royalty_assessments.sql', '038_emcore_royalty_assessments.sql',
    '039_emcore_royalty_cadastre_snapshots.sql', '039_emcore_royalty_cadastre_snapshots.sql'] as $file) {
    $db->exec(file_get_contents($repo . '/database/migrations/' . $file));
}
$db->exec("CREATE TABLE fixture_flags (id INT PRIMARY KEY, fail_letters TINYINT DEFAULT 0,
    revoke_letter TINYINT DEFAULT 0, fail_audit TINYINT DEFAULT 0, fail_storage TINYINT DEFAULT 0);
    INSERT INTO fixture_flags (id) VALUES (1);
    CREATE TRIGGER fixture_royalties_audit BEFORE INSERT ON emcore_audit_log FOR EACH ROW
    BEGIN IF NEW.module_key='royalties' AND (SELECT fail_audit FROM fixture_flags WHERE id=1)=1
    THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Fixture audit failure'; END IF; END");
$db->exec("INSERT INTO emcore_mines (id,mine_name,alias_name,cadastre_code,relationship_type,deleted_at) VALUES
(1,'زبرکوه','آهن شرق','0211302','owned',NULL),
(2,'زبرکوه','معدن دیگر','211303','contractor',NULL),
(3,'معدن حذف‌شده','قدیمی','999','owned',NOW()),
(4,'بیشه',NULL,NULL,'personnel_related',NULL)");
// Verify upgrading populated integer-amount tables preserves their full range.
$db->exec("INSERT INTO emcore_royalty_assessments (mine_id,performance_year,royalty_amount,prior_debt,created_by_usr_uid)
    VALUES (1,1399,99999999999999999999,-123,'11111111111111111111111111111111')");
$annualId = $db->lastInsertId();
$db->prepare("INSERT INTO emcore_royalty_assessment_details (assessment_id,sort_order,mineral_name,base_price,royalty_amount)
    VALUES (?,1,'fixture',0,99999999999999999999)")->execute([$annualId]);
$db->exec("INSERT INTO emcore_royalty_cadastre_snapshots (mine_id,observation_year,observation_month,payable_balance,prior_years_debt,
    original_filename,storage_path,mime_type,file_size,sha256,created_by_usr_uid)
    VALUES (1,1399,1,99999999999999999999,-1,'fixture.png','fixture','image/png',1,REPEAT('a',64),'11111111111111111111111111111111')");
$snapshotId = $db->lastInsertId();
$fractional = file_get_contents($repo . '/database/migrations/040_emcore_royalty_fractional_amounts.sql');
$db->exec($fractional);
$db->exec($fractional);
$beforeAnnual = $db->query('SELECT royalty_amount,prior_debt,announced_balance FROM emcore_royalty_assessments')->fetch(PDO::FETCH_ASSOC);
$beforeDetail = $db->query('SELECT royalty_amount,base_price FROM emcore_royalty_assessment_details')->fetch(PDO::FETCH_ASSOC);
$beforeSnapshot = $db->query('SELECT payable_balance,prior_years_debt,discount_amount FROM emcore_royalty_cadastre_snapshots')->fetch(PDO::FETCH_ASSOC);
if ($beforeAnnual !== ['royalty_amount'=>'99999999999999999999.000000','prior_debt'=>'-123.000000','announced_balance'=>null]
    || $beforeDetail !== ['royalty_amount'=>'99999999999999999999.000000','base_price'=>'0.000000']
    || $beforeSnapshot !== ['payable_balance'=>'99999999999999999999.000000','prior_years_debt'=>'-1.000000','discount_amount'=>null]) {
    throw new RuntimeException('Migration did not preserve existing exact amounts');
}
$db->prepare('DELETE FROM emcore_royalty_assessments WHERE id=?')->execute([$annualId]);
$db->prepare('DELETE FROM emcore_royalty_cadastre_snapshots WHERE id=?')->execute([$snapshotId]);
echo "Royalties fixture ready. Migration applied twice.\n";
