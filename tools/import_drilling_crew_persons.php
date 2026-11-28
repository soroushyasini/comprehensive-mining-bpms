<?php

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('EMCORE_NATIVE_CONTEXT', true);
require_once dirname(__DIR__) . '/emcore_api/_audit.php';

function crew_person_key($firstName, $lastName)
{
    $name = str_replace(['ي', 'ى', 'ك'], ['ی', 'ی', 'ک'], $firstName . ' ' . $lastName);
    return preg_replace('/[\s\x{200C}\x{200D}-]+/u', '', $name);
}

function crew_read_approved_persons($path)
{
    $file = $path !== '' && is_file($path) ? fopen($path, 'rb') : false;
    if (!$file) {
        throw new RuntimeException('Pass a readable CSV of approved persons.');
    }
    try {
        $header = fgetcsv($file, 0, ',', '"', '');
        if ($header && substr($header[0], 0, 3) === "\xEF\xBB\xBF") {
            $header[0] = substr($header[0], 3);
        }
        if ($header !== ['first_name', 'last_name']) {
            throw new RuntimeException('Expected the CSV columns first_name and last_name.');
        }
        $approved = [];
        $line = 1;
        while (($fields = fgetcsv($file, 0, ',', '"', '')) !== false) {
            $line++;
            if ($fields === [null]) continue;
            if (count($fields) !== 2) throw new RuntimeException('Invalid CSV row ' . $line);
            $names = array_map('trim', $fields);
            foreach ($names as $name) {
                if ($name === '' || !mb_check_encoding($name, 'UTF-8') || mb_strlen($name, 'UTF-8') > 100) {
                    throw new RuntimeException('Invalid name on CSV row ' . $line);
                }
            }
            $key = crew_person_key($names[0], $names[1]);
            if (isset($approved[$key])) throw new RuntimeException('Duplicate name on CSV row ' . $line);
            $approved[$key] = ['first_name' => $names[0], 'last_name' => $names[1]];
        }
        if (!$approved) throw new RuntimeException('No approved persons in CSV.');
        return $approved;
    } finally {
        fclose($file);
    }
}

try {
    $commit = false;
    $actorUid = '';
    foreach (array_slice($argv, 2) as $argument) {
        if ($argument === '--commit') {
            $commit = true;
        } elseif (strpos($argument, '--actor-usr-uid=') === 0) {
            $actorUid = substr($argument, strlen('--actor-usr-uid='));
        } else {
            throw new RuntimeException('Unknown option ' . $argument);
        }
    }
    $approved = crew_read_approved_persons($argv[1] ?? '');
    if ($commit) {
        if (!preg_match('/^[A-Za-z0-9]{32}$/', $actorUid)) {
            throw new RuntimeException('--commit requires --actor-usr-uid for an active person administrator.');
        }
        session_start(['use_cookies' => 0]);
        $_SESSION['USER_LOGGED'] = $actorUid;
        try {
            emcore_require_permission('persons', 'create');
        } finally {
            session_abort();
        }
    }

    $db = emcore_db();
    if ($commit) {
        $db->exec('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
        $db->beginTransaction();
    }
    $existing = [];
    $sql = 'SELECT id, first_name, last_name, is_active, deleted_at FROM emcore_persons ORDER BY id';
    foreach ($db->query($sql . ($commit ? ' FOR UPDATE' : '')) as $person) {
        $existing[crew_person_key($person['first_name'], $person['last_name'])][] = $person;
    }

    $create = [];
    $alreadyPresent = [];
    $needsReview = [];
    foreach ($approved as $key => $name) {
        $matches = $existing[$key] ?? [];
        if (!$matches) {
            $create[] = $name;
        } elseif (count($matches) === 1 && (int)$matches[0]['is_active'] === 1 && $matches[0]['deleted_at'] === null) {
            $alreadyPresent[] = $name + ['id' => (int)$matches[0]['id']];
        } else {
            $needsReview[] = $name + ['matching_ids' => array_column($matches, 'id')];
        }
    }

    $created = [];
    if ($commit && !$needsReview) {
        $insert = $db->prepare(
            'INSERT INTO emcore_persons (first_name, last_name, is_active, created_at, updated_at)
             VALUES (:first_name, :last_name, 1, NOW(), NOW())'
        );
        $read = $db->prepare('SELECT * FROM emcore_persons WHERE id = :id');
        foreach ($create as $name) {
            $insert->execute($name);
            $id = (int)$db->lastInsertId();
            $read->execute(['id' => $id]);
            emcore_audit('persons', 'create', 'person', $id, null, $read->fetch(), ['source' => 'drilling_crew_import']);
            $created[] = $name + ['id' => $id];
        }
        $db->commit();
    } elseif ($commit) {
        $db->rollBack();
    }

    echo json_encode([
        'mode' => $commit ? 'commit' : 'dry-run',
        'create_count' => count($create),
        'created' => $created,
        'already_present' => $alreadyPresent,
        'needs_review' => $needsReview,
    ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
    if ($needsReview) exit(1);
} catch (Throwable $exception) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    fwrite(STDERR, $exception->getMessage() . PHP_EOL);
    exit(1);
}
