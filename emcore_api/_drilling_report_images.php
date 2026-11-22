<?php

const EMCORE_DRILLING_IMAGE_MAX_BYTES = 5242880;
const EMCORE_DRILLING_IMAGE_MAX_COUNT = 8;

function emcore_drilling_image_root()
{
    $configPath = __DIR__ . '/emcore_config.php';
    $local = is_file($configPath) ? require $configPath : [];
    $setting = trim((string)(getenv('EMCORE_DRILLING_IMAGE_STORAGE_ROOT') ?: ($local['drilling_image_storage_root'] ?? '')));
    $root = $setting === '' ? false : realpath($setting);
    $web = !empty($_SERVER['DOCUMENT_ROOT']) ? realpath($_SERVER['DOCUMENT_ROOT']) : false;
    if (!$root || !is_dir($root) || !is_writable($root) || ($web && (strcasecmp($root, $web) === 0
        || stripos($root, rtrim($web, '/\\') . DIRECTORY_SEPARATOR) === 0))) {
        throw new EmcoreHttpException(503, 'مخزن خصوصی تصاویر گزارش آماده نیست');
    }
    return $root;
}

function emcore_drilling_validate_images()
{
    $input = $_FILES['report_images'] ?? ['error' => []];
    if (!is_array($input['error'] ?? null) || count($input['error']) > EMCORE_DRILLING_IMAGE_MAX_COUNT) {
        throw new EmcoreHttpException(422, 'حداکثر ۸ تصویر برای هر گزارش مجاز است');
    }
    if (isset($_POST['image_count']) && (string)count($input['error']) !== $_POST['image_count']) {
        throw new EmcoreHttpException(422, 'همهٔ تصاویر دریافت نشدند. محدودیت بارگذاری سرور را بررسی کنید');
    }
    if (!$input['error']) return [];
    $images = [];
    $mimeTypes = ['jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png'];
    if (!class_exists('finfo')) throw new EmcoreHttpException(503, 'اعتبارسنجی تصاویر در سرور آماده نیست');
    $inspector = new finfo(FILEINFO_MIME_TYPE);
    foreach ($input['error'] as $key => $error) {
        $tmp = $input['tmp_name'][$key] ?? null;
        $name = $input['name'][$key] ?? null;
        if ($error !== UPLOAD_ERR_OK || !is_string($tmp) || !is_uploaded_file($tmp) || !is_string($name)) {
            throw new EmcoreHttpException(422, 'بارگذاری تصویر کامل نشد. اندازهٔ فایل را بررسی کنید');
        }
        $name = basename(str_replace('\\', '/', $name));
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $size = filesize($tmp);
        if (!$size || $size > EMCORE_DRILLING_IMAGE_MAX_BYTES) throw new EmcoreHttpException(422, 'حداکثر اندازهٔ هر تصویر ۵ مگابایت است');
        if (!mb_check_encoding($name, 'UTF-8') || mb_strlen($name, 'UTF-8') > 255 || preg_match('/[\x00-\x1F\x7F]/', $name)
            || !isset($mimeTypes[$ext]) || $inspector->file($tmp) !== $mimeTypes[$ext]) {
            throw new EmcoreHttpException(422, 'فقط تصویر معتبر JPEG یا PNG پذیرفته می‌شود');
        }
        $dims = @getimagesize($tmp);
        if (!$dims || $dims['mime'] !== $mimeTypes[$ext] || $dims[0] < 1 || $dims[1] < 1 || $dims[0] * $dims[1] > 40000000) {
            throw new EmcoreHttpException(422, 'محتوا یا ابعاد تصویر معتبر نیست');
        }
        $tail = file_get_contents($tmp, false, null, max(0, $size - 1024));
        if ($tail === false || ($ext === 'png' ? substr($tail, -12) !== "\x00\x00\x00\x00IEND\xae\x42\x60\x82" : strpos($tail, "\xff\xd9") === false)) {
            throw new EmcoreHttpException(422, 'فایل تصویر ناقص است');
        }
        $images[] = ['tmp' => $tmp, 'name' => $name, 'ext' => $ext === 'jpeg' ? 'jpg' : $ext,
            'mime' => $mimeTypes[$ext], 'size' => $size, 'hash' => hash_file('sha256', $tmp)];
    }
    return $images;
}

function emcore_drilling_report_images($db, $id)
{
    $query = $db->prepare('SELECT id, original_filename, mime_type, size_bytes, created_at
        FROM emcore_drilling_report_images WHERE report_id = ? AND deleted_at IS NULL ORDER BY id');
    $query->execute([$id]);
    return $query->fetchAll();
}

// Called inside the report write transaction, with the parent report locked on updates.
function emcore_drilling_apply_images($db, $id, $images, $remove, &$written)
{
    if (!$images && !$remove) return;
    $active = array_map('intval', array_column(emcore_drilling_report_images($db, $id), 'id'));
    if (array_diff($remove, $active)) throw new EmcoreHttpException(409, 'فهرست تصاویر تغییر کرده است. گزارش را دوباره باز کنید');
    if (count($active) - count($remove) + count($images) > EMCORE_DRILLING_IMAGE_MAX_COUNT) {
        throw new EmcoreHttpException(422, 'حداکثر ۸ تصویر برای هر گزارش مجاز است');
    }
    if ($remove) {
        $retire = $db->prepare('UPDATE emcore_drilling_report_images SET deleted_at = NOW() WHERE id = ? AND report_id = ?');
        foreach ($remove as $fileId) $retire->execute([$fileId, $id]);
    }
    if (!$images) return;
    $root = emcore_drilling_image_root();
    $insert = $db->prepare('INSERT INTO emcore_drilling_report_images
        (report_id, original_filename, stored_filename, mime_type, size_bytes, sha256, created_by_usr_uid) VALUES (?, ?, ?, ?, ?, ?, ?)');
    $actor = emcore_current_user()['USR_UID'];
    foreach ($images as $image) {
        $name = bin2hex(random_bytes(16)) . '.' . $image['ext'];
        $path = $root . DIRECTORY_SEPARATOR . $name;
        if (!move_uploaded_file($image['tmp'], $path)) throw new EmcoreHttpException(503, 'ذخیرهٔ تصویر انجام نشد. دوباره تلاش کنید');
        $written[] = $path;
        @chmod($path, 0660);
        $insert->execute([$id, $image['name'], $name, $image['mime'], $image['size'], $image['hash'], $actor]);
    }
}

function emcore_drilling_send_image($db, $reportId, $fileId, $download)
{
    $query = $db->prepare('SELECT i.original_filename, i.stored_filename, i.mime_type, i.size_bytes, i.sha256
        FROM emcore_drilling_report_images i JOIN emcore_drilling_reports r ON r.id = i.report_id AND r.deleted_at IS NULL
        WHERE i.report_id = ? AND i.id = ? AND i.deleted_at IS NULL');
    $query->execute([$reportId, $fileId]);
    $row = $query->fetch();
    if (!$row) throw new EmcoreHttpException(404, 'تصویر گزارش یافت نشد');
    if (!preg_match('/^[a-f0-9]{32}\.(jpg|png)$/D', $row['stored_filename'], $parts)) throw new RuntimeException('Invalid stored drilling image name');
    $root = emcore_drilling_image_root();
    $path = realpath($root . DIRECTORY_SEPARATOR . $row['stored_filename']);
    if (!$path || stripos($path, rtrim($root, '/\\') . DIRECTORY_SEPARATOR) !== 0 || !is_file($path)
        || !hash_equals($row['sha256'], (string)hash_file('sha256', $path))) {
        throw new EmcoreHttpException(404, 'تصویر در مخزن یافت نشد یا قابل خواندن نیست');
    }
    header('Content-Type: ' . $row['mime_type']);
    header('Content-Length: ' . $row['size_bytes']);
    header('Content-Disposition: ' . ($download ? 'attachment' : 'inline') . '; filename="report-' . $fileId . '.' . $parts[1]
        . '"; filename*=UTF-8\'\'' . rawurlencode($row['original_filename']));
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
    readfile($path);
    exit;
}
