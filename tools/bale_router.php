<?php
// Test-only, inside the disposable container.
if (PHP_SAPI !== 'cli-server' || getenv('EMCORE_DB_USER') !== 'root' ||
    getenv('EMCORE_DB_DSN') !== 'mysql:host=db;dbname=fixture;charset=utf8mb4') exit;
session_start();
$_SERVER['HTTPS']='on';
$_SESSION['USER_LOGGED'] = str_repeat($_POST['who'] ?? 'a',32);
if (isset($_POST['admin'])) require __DIR__.'/emcore_notification_admin.php';
if (isset($_POST['reminder'])) require __DIR__.'/emcore_reminders.php';
require __DIR__.'/emcore_bale.php';
