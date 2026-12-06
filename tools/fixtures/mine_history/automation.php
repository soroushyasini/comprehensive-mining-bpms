<?php

$provider = require dirname(__DIR__) . '/contracts_automation.php';
return static function ($operation, $actor, $input) use ($provider) {
    if ((int)emcore_db()->query('SELECT fail_letters FROM fixture_flags WHERE id=1')->fetchColumn()) {
        throw new RuntimeException('Fixture correspondence connection failure');
    }
    // The mine-history reader has the same letter scope as the contracts reader.
    $scope = $actor === str_repeat('1', 32) ? str_repeat('2', 32) : str_repeat('5', 32);
    return $provider($operation, $scope, $input);
};
