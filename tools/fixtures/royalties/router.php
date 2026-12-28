<?php
if (getenv('EMCORE_ROYALTIES_FIXTURE') !== '1'
    || !preg_match('/;dbname=emcore_royalties_fixture(?:;|$)/', getenv('EMCORE_DB_DSN'))) {
    http_response_code(404);
    exit;
}
$repo = dirname(__DIR__, 3);
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($path === '/panel') {
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">';
    echo '<script src="/fixture-jquery.js"></script>';
    readfile($repo . '/panels/emcore_royalties_panel.html');
    exit;
}
if ($path === '/fixture-jquery.js') {
    header('Content-Type: application/javascript');
    readfile(getenv('EMCORE_FIXTURE_JQUERY'));
    exit;
}
if (preg_match('~^/emcore_assets/((?:emcore-ui|royalties|royalties-numbers|royalties-assessments|royalties-cadastre|correspondence-browser)\.(?:js|css)|fonts/Vazirmatn-(?:Regular|Medium|SemiBold|Bold)\.ttf)$~', $path)) {
    $types = ['js' => 'application/javascript', 'css' => 'text/css', 'ttf' => 'font/ttf'];
    header('Content-Type: ' . $types[pathinfo($path, PATHINFO_EXTENSION)]);
    readfile($repo . $path);
    exit;
}
if (!in_array($path, ['/emcore_api/emcore_royalties.php', '/emcore_api/emcore_mines.php', '/fixture/state'], true)) {
    http_response_code(404);
    exit;
}
session_start();
$actors = ['editor', 'reader', 'mines_only', 'write_only', 'inactive', 'creator', 'updater', 'deleter'];
$actor = $_SERVER['HTTP_X_ROYALTIES_FIXTURE_ACTOR'] ?? 'editor';
$index = array_search($actor, $actors, true);
if ($index === false) {
    unset($_SESSION['USER_LOGGED']);
} else {
    $_SESSION['USER_LOGGED'] = str_repeat((string)($index + 1), 32);
}
if ($path === '/fixture/state') {
    if ($actor !== 'editor') {
        http_response_code(403);
        exit;
    }
    require $repo . '/emcore_api/_bootstrap.php';
    foreach (['fail_letters', 'revoke_letter', 'fail_audit', 'fail_storage'] as $flag) {
        if (isset($_POST[$flag])) {
            emcore_db()->prepare("UPDATE fixture_flags SET $flag=? WHERE id=1")->execute([(int)$_POST[$flag]]);
        }
    }
    $audit = emcore_db()->query("SELECT action, entity_type, entity_id, before_data, after_data FROM emcore_audit_log
        WHERE module_key='royalties' ORDER BY id")->fetchAll();
    $files = 0;
    $root = getenv('EMCORE_MINE_HISTORY_STORAGE_ROOT');
    if ($root && is_dir($root)) {
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)) as $file) {
            if ($file->isFile()) $files++;
        }
    }
    emcore_json(['audit' => $audit, 'file_count' => $files]);
}
putenv('EMCORE_CONTRACTS_AUTOMATION_ADAPTER=' . __DIR__ . '/automation.php');
require_once $repo . '/emcore_api/_bootstrap.php';
if (emcore_db()->query('SELECT fail_storage FROM fixture_flags WHERE id=1')->fetchColumn()) {
    putenv('EMCORE_MINE_HISTORY_STORAGE_ROOT='); // Simulate unavailable private storage for this request.
}
require $repo . $path;
