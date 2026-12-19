<?php
// SQL integration test, exclusively on the disposable contracts fixture.
if (PHP_SAPI!=='cli' || getenv('EMCORE_CONTRACTS_FIXTURE')!=='1'
    || !preg_match('/;dbname=emcore_contracts_fixture(?:;|$)/',getenv('EMCORE_DB_DSN') ?: '')) exit(1);

require_once dirname(__DIR__).'/emcore_api/_contracts_archive.php';

$db = emcore_db();
$db->exec("CREATE TEMPORARY TABLE auto_letter (id BIGINT PRIMARY KEY,number VARCHAR(100),
            subject VARCHAR(250),letter_date DATE,letter_type VARCHAR(20),draft TINYINT,security VARCHAR(20),dabirkhaneh_id INT,
            organization_id INT,internal_letter_number VARCHAR(50),internal_letter_date DATE,letter_tag VARCHAR(50),status TINYINT);
    CREATE TEMPORARY TABLE auto_organization (id INT PRIMARY KEY,name VARCHAR(150),deleted TINYINT);
    CREATE TEMPORARY TABLE auto_based_info (value VARCHAR(20),type VARCHAR(20),deleted TINYINT,name VARCHAR(50));
    CREATE TEMPORARY TABLE auto_letter_receiver (id INT PRIMARY KEY,letter_id BIGINT,from_user CHAR(32),to_user CHAR(32));
    CREATE TEMPORARY TABLE auto_dabirkhaneh (id INT PRIMARY KEY,name VARCHAR(100),deleted TINYINT);
    CREATE TEMPORARY TABLE auto_dabirkhaneh_user (dabirkhaneh_id INT,USR_UID CHAR(32),deleted TINYINT,supervisor TINYINT);
    INSERT INTO auto_based_info VALUES ('normal','security_type',0,'عادی');
    INSERT INTO auto_dabirkhaneh VALUES (7,'دبیرخانهٔ الف',0),(8,'دبیرخانهٔ ب',0);
    INSERT INTO auto_organization VALUES (4,'پیمانکار نمونهٔ شرق',0),(5,'شرکت نمونهٔ غرب',0),(6,'سازمان حذف‌شده',1);
    INSERT INTO auto_letter VALUES (101,'1405/123','ناظر نمونه','2026-11-24','import',0,'normal',7,4,'ف/315','2026-11-23','بازدید',0),
        (102,'1405/123','گزارش نمونه','2026-11-24','import',0,'normal',8,5,'315','2026-11-22','آزمایش',1),
        (103,'1405/125','پیش‌نویس','2026-11-23','import',1,'normal',7,4,'ف/315',NULL,'',0),
        (104,'1405/984','ارسال نمونه','2026-11-23','export',0,'normal',8,6,'ف/315',NULL,'',0),
        (105,'1405/985','نامه بدون ارجاع','2026-11-23','export',0,'normal',8,5,'',NULL,'',0),
        (106,'1405/986','نامه محرمانه','2026-11-23','export',0,'secret',8,5,'',NULL,'',0)");

$sender = str_repeat('1',32);
$receiver = str_repeat('2',32);
$supervisor = str_repeat('3',32);
ct_query('INSERT INTO auto_dabirkhaneh_user VALUES (7,?,0,1)',[$supervisor]);
ct_query('INSERT INTO auto_letter_receiver VALUES (1,101,?,?),(2,101,?,?),(3,102,?,?),(4,103,?,?),(5,104,?,?)',
    [$sender,$receiver,$sender,$receiver,$sender,$receiver,$sender,$receiver,$sender,$receiver]);

$adapter=ct_automation_database_adapter();
function ct_test_automation($condition,$name) {
    if (!$condition) throw new RuntimeException($name);
}
$search=static function ($actor,$registry,$term) use ($adapter) {
    return array_column($adapter('search',$actor,['registry_id'=>$registry,'term'=>$term,'limit'=>25]),'id');
};
$offices=$adapter('registries',$supervisor,['term'=>'دبیرخانه','limit'=>25]);
ct_test_automation(array_column($offices,'id')===['7'],'Registry suggestions with accessible letters');
ct_test_automation($search($receiver,'7','۱۲')===['101'],'Registry-scoped search with localized digits and one result per letter');
ct_test_automation($search($receiver,'8','۱۲')===['102'],'The same number can exist in another registry');
ct_test_automation($search($receiver,'7','%')===[],'Percent is a literal search character');
ct_test_automation($search($receiver,'7','125')===[],'Draft excluded');
ct_test_automation($adapter('resolve',$supervisor,['id'=>'102'])===null,'Other registry');
ct_test_automation($adapter('resolve_linked',$supervisor,['id'=>'102'])['registry_number']==='1405/123','Linked ordinary letter can be displayed to a different contract reader');
ct_test_automation($adapter('resolve_linked',$supervisor,['id'=>'105'])['subject']==='نامه بدون ارجاع','Linked ordinary letter remains accessible if its referrals change');
ct_test_automation($adapter('resolve_linked',$supervisor,['id'=>'103'])===null,'Linked draft excluded');
ct_test_automation($adapter('resolve_linked',$supervisor,['id'=>'106'])===null,'Linked confidential letter excluded');
ct_test_automation($adapter('resolve',$supervisor,['id'=>'102'])===null,'Normal selection still uses the actor scope');
$linked=$adapter('resolve',$sender,['id'=>'101']);
ct_test_automation($linked['registry_number']==='1405/123' && $linked['registry_name']==='دبیرخانهٔ الف','Stable letter reference');
ct_test_automation(array_column($adapter('organizations',$supervisor,['term'=>'نمونه','limit'=>25]),'id')===['4'],'Organization suggestions respect letter visibility');
ct_test_automation(!in_array('6',array_column($adapter('organizations',$receiver,['term'=>'','limit'=>25]),'id'),true),'Deleted organizations are excluded');
$browseDefaults=['term'=>'','tag'=>'','inbound_number'=>'','type'=>'','status'=>'','registry_id'=>null,'organization_id'=>null,
    'from_date'=>null,'to_date'=>null,'inbound_from'=>null,'inbound_to'=>null,'offset'=>0];
$browse=static function ($actor,$filters) use ($adapter,$browseDefaults) {
    return array_column($adapter('browse',$actor,$filters+$browseDefaults),'id');
};
ct_test_automation($browse($receiver,['inbound_number'=>'ف۳۱۵'])===['101'],'Localized incoming search ignores separators and excludes outgoing letters');
ct_test_automation($browse($receiver,['term'=>'گزارش نمونه','organization_id'=>'5','status'=>'1'])===['102'],'Subject plus organization and status');
ct_test_automation($browse($receiver,['term'=>'پیمانکار شرق','inbound_from'=>'2026-11-23','tag'=>'بازدید'])===['101'],'Organization text, incoming date and tag');
ct_test_automation($browse($supervisor,['term'=>'۱۴۰۵/۱۲۳'])===['101'],'Advanced search only returns visible letters');
echo "Automation database adapter: registry suggestions, partial number search and letter references passed.\n";
