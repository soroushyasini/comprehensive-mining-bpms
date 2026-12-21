<?php

require_once __DIR__ . '/_correspondence.php';

function emcore_royalty_letter_public($letterId, $actor, &$connected)
{
    if ($letterId === null) {
        return ['letter' => null, 'letter_status' => 'none'];
    }
    $letter = null;
    if ($connected) {
        try {
            $letter = emcore_correspondence_resolve($actor, (string)$letterId, true);
        } catch (EmcoreHttpException $error) {
            if ($error->status !== 503) {
                throw $error;
            }
            $connected = false;
        }
    }
    if ($letter !== null) {
        $letter['id'] = (string)$letterId;
    }
    return [
        'letter' => $letter,
        'letter_status' => $letter !== null ? 'available' : ($connected ? 'restricted' : 'unavailable'),
    ];
}

function emcore_royalty_require_connection()
{
    if (!emcore_correspondence_enabled()) {
        throw new EmcoreHttpException(503, 'اتصال به سامانهٔ مکاتبات در دسترس نیست');
    }
}
