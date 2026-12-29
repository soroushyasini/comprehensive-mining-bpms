-- Read only. Filter to a single reminder id if required. All timestamps UTC.
SELECT r.id,r.state,r.revision,r.next_at,o.seq_no,o.due_at,d.stage,
 d.state delivery_state,d.attempts,d.scheduled_at,d.updated_at
 FROM emcore_reminders r LEFT JOIN emcore_reminder_occurrences o ON o.reminder_id=r.id
 LEFT JOIN emcore_reminder_deliveries d ON d.occurrence_id=o.id
 ORDER BY r.id DESC,o.id DESC,d.stage LIMIT 30;
