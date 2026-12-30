-- Read only. Times UTC. No note, file or callback content.
SELECT f.id,f.parent_id,f.occurrence_id,f.mode,f.review,f.state,f.round_no,f.rev,o.due_at,o.closed_at,r.next_at
FROM emcore_followups f JOIN emcore_reminder_occurrences o ON o.id=f.occurrence_id
JOIN emcore_reminders r ON r.id=o.reminder_id ORDER BY f.id DESC LIMIT 20;
SELECT task_id,channel,verb,round_no,before_state,after_state,stamp,level
FROM emcore_followup_events ORDER BY id DESC LIMIT 30;
SELECT task_id,reason,due_at,state,attempts,updated_at FROM emcore_followup_jobs ORDER BY id DESC LIMIT 30;
