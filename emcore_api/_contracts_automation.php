<?php

function ct_automation_enabled()
{
    static $enabled;
    if ($enabled===null) {
        $value = getenv('EMCORE_CONTRACTS_AUTOMATION_ENABLED');
        $file = __DIR__.'/emcore_config.php';
        $local = $value===false && is_file($file) ? require $file : [];
        $enabled = filter_var($value!==false ? $value : ($local['contracts_automation_enabled'] ?? false),FILTER_VALIDATE_BOOLEAN);
    }
    return $enabled;
}

function ct_automation_like($value)
{
    return '%'.strtr($value,['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
}

function ct_automation_database_adapter()
{
    return static function ($operation,$actor,$input) {
        $visible = "l.letter_type IN ('import','export','internal') AND l.draft=0
            AND l.security NOT IN ('secret','hard_secret')
            AND EXISTS (SELECT 1 FROM auto_based_info s WHERE s.value=l.security AND s.type='security_type' AND s.deleted=0
                AND (s.value IN ('normal','ordinary') OR s.name IN ('عادی','معمولی')))
            AND EXISTS (
                SELECT 1 FROM auto_letter_receiver r WHERE r.letter_id=l.id AND (
                    r.from_user=? OR r.to_user=? OR EXISTS (
                        SELECT 1 FROM auto_dabirkhaneh_user du WHERE du.dabirkhaneh_id=l.dabirkhaneh_id
                            AND du.USR_UID=? AND du.deleted=0 AND du.supervisor=1
                    )
                )
            )";
        $actorScope = [$actor,$actor,$actor];

        if ($operation==='registries') {
            $limit = max(1,min(25,(int)$input['limit']));
            return ct_all("SELECT CAST(d.id AS CHAR) AS id,d.name FROM auto_dabirkhaneh d
                WHERE d.deleted=0 AND d.name LIKE ? ESCAPE '!'
                AND EXISTS (SELECT 1 FROM auto_letter l WHERE l.dabirkhaneh_id=d.id AND l.number<>'' AND $visible)
                ORDER BY d.name,d.id LIMIT $limit",array_merge([ct_automation_like($input['term'])],$actorScope));
        }
        $select = "SELECT CAST(l.id AS CHAR) AS id,l.number AS registry_number,d.name AS registry_name,l.subject
            FROM auto_letter l JOIN auto_dabirkhaneh d ON d.id=l.dabirkhaneh_id WHERE l.number<>'' AND $visible";
        if ($operation==='search') {
            $limit = max(1,min(25,(int)$input['limit']));
            $term = $input['term'];
            return ct_all($select." AND l.dabirkhaneh_id=? AND d.deleted=0
                AND (l.number LIKE ? ESCAPE '!' OR l.number LIKE ? ESCAPE '!')
                ORDER BY l.letter_date DESC,l.id DESC LIMIT $limit",
                array_merge($actorScope,[$input['registry_id'],ct_automation_like($term),ct_automation_like(emcore_mh_digits($term))]));
        }
        if ($operation!=='resolve') throw new LogicException('Unknown correspondence operation');
        $link = ct_one($select.' AND l.id=?',array_merge($actorScope,[$input['id']]));
        return $link ?: null;
    };
}
