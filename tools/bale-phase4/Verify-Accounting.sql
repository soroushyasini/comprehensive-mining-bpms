-- Read only. Replace 0 with the task number shown in EMCORE (without #).
-- Run the whole file in the phase 4 database. UTC timestamps.
SET @task_id = 0;
SELECT f.id, f.mode, f.review, f.state, f.round_no,
       (SELECT COUNT(*) FROM emcore_followup_people p WHERE p.task_id=f.id) AS participants,
       (SELECT COUNT(*) FROM emcore_followup_events e WHERE e.task_id=f.id AND e.verb='finish') AS completions
FROM emcore_followups f WHERE f.id=@task_id;
SELECT u.USR_USERNAME AS person, p.status, p.lost, d.state AS initial_delivery,
       d.updated_at AS delivery_utc, l.verified_at IS NOT NULL AS linked_now,
       COALESCE(a.can_upload,0) AS bale_upload, COALESCE(a.can_receive,0) AS bale_receive
FROM emcore_followup_people p JOIN emcore_followups f ON f.id=p.task_id
LEFT JOIN USERS u ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=p.usr_uid
LEFT JOIN emcore_bale_links l ON l.usr_uid=p.usr_uid
LEFT JOIN emcore_notification_file_rights a ON a.usr_uid=p.usr_uid
LEFT JOIN emcore_reminder_deliveries d ON d.occurrence_id=f.occurrence_id AND d.usr_uid=p.usr_uid AND d.stage=0
WHERE p.task_id=@task_id ORDER BY person;
SELECT e.id, u.USR_USERNAME AS person, e.channel, e.verb,e.stamp AS event_utc,
       e.after_state,e.level,e.ext,OCTET_LENGTH(e.attachment) AS file_bytes
FROM emcore_followup_events e
LEFT JOIN USERS u ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=e.actor
WHERE e.task_id=@task_id ORDER BY e.id;
SELECT j.reason, j.state, j.attempts, j.updated_at AS update_utc, u.USR_USERNAME AS person
FROM emcore_followup_jobs j
LEFT JOIN USERS u ON CONVERT(u.USR_UID USING utf8mb4) COLLATE utf8mb4_unicode_ci=j.usr_uid
WHERE j.task_id=@task_id ORDER BY j.id;
