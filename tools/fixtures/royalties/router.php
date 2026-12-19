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
if (preg_match('~^/emcore_assets/((?:emcore-ui|royalties)\.(?:js|css)|fonts/Vazirmatn-(?:Regular|Medium|SemiBold|Bold)\.ttf)$~', $path)) {
    $types = ['js' => 'application/javascript', 'css' => 'text/css', 'ttf' => 'font/ttf'];
    header('Content-Type: ' . $types[pathinfo($path, PATHINFO_EXTENSION)]);
    readfile($repo . $path);
    exit;
}
if ($path !== '/emcore_api/emcore_royalties.php') {
    http_response_code(404);
    exit;
}
session_start();
$actors = ['editor', 'reader', 'mines_only', 'write_only', 'inactive'];
$actor = $_SERVER['HTTP_X_ROYALTIES_FIXTURE_ACTOR'] ?? 'editor';
$index = array_search($actor, $actors, true);
if ($index === false) {
    unset($_SESSION['USER_LOGGED']);
} else {
    $_SESSION['USER_LOGGED'] = str_repeat((string)($index + 1), 32);
}
require $repo . $path;
