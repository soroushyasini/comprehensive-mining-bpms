-- Shared by the dry run and the transactional import. All writes are temporary.
CREATE TEMPORARY TABLE cm_hits (
  seq INT UNSIGNED NOT NULL, card_id BIGINT UNSIGNED NOT NULL, reason CHAR(1) NOT NULL,
  PRIMARY KEY(seq,card_id,reason)
) ENGINE=InnoDB;

INSERT IGNORE INTO cm_hits
SELECT p.id,c.id,'N' FROM cm_cards p JOIN emcore_business_cards c
 ON p.contact_key=c.contact_key AND p.organization_key=c.organization_key;
INSERT IGNORE INTO cm_hits
SELECT p.id,c.id,'O' FROM cm_cards p JOIN emcore_business_cards c
 ON p.organization_key=c.organization_key AND (p.contact_key IS NULL OR c.contact_key IS NULL);
INSERT IGNORE INTO cm_hits
SELECT p.card_id,c.card_id,'C' FROM cm_points p JOIN emcore_business_card_contact_points c
 ON (p.kind='email' AND c.kind='email' AND p.normalized_value=c.normalized_value)
 OR (p.kind='mobile' AND c.kind IN ('mobile','phone') AND (
      p.normalized_value=c.normalized_value
      OR (p.normalized_value REGEXP '^09[0-9]{9}$' AND c.normalized_value=CONCAT('98',SUBSTRING(p.normalized_value,2)))
      OR (p.normalized_value REGEXP '^989[0-9]{9}$' AND c.normalized_value=CONCAT('0',SUBSTRING(p.normalized_value,3)))
 ));
INSERT IGNORE INTO cm_hits
SELECT p.card_id,f.card_id,'I' FROM cm_files p JOIN emcore_business_card_files f ON p.sha256=f.sha256;

CREATE TEMPORARY TABLE cm_match_rollup AS
SELECT seq,COUNT(DISTINCT card_id) AS targets,MIN(card_id) AS card_id,
       SUM(reason='N') AS exact_identity,SUM(reason='C') AS contact_match,
       GROUP_CONCAT(DISTINCT card_id ORDER BY card_id) AS possible_ids
FROM cm_hits GROUP BY seq;

CREATE TEMPORARY TABLE cm_source_rollup AS
SELECT p.card_id AS seq,COUNT(*) AS source_count,COUNT(s.id) AS seen,
       SUM(CASE WHEN s.id IS NOT NULL AND BINARY p.content_hash<>BINARY s.content_hash THEN 1 ELSE 0 END) AS changed_count,
       MIN(s.card_id) AS first_card,MAX(s.card_id) AS last_card
FROM cm_sources p LEFT JOIN emcore_business_card_source_records s ON s.source_key=p.source_key
GROUP BY p.card_id;

CREATE TEMPORARY TABLE cm_decisions AS
SELECT p.id AS seq, p.contact_name, p.organization_name, f.stored_filename, f.sha256,
 CASE
  WHEN s.seen>0 THEN CASE WHEN s.seen=s.source_count AND s.changed_count=0 AND s.first_card=s.last_card
                                AND existing.id IS NOT NULL AND existing.deleted_at IS NULL
                           THEN 'already_imported' ELSE 'source_conflict' END
  WHEN o.seq IS NOT NULL THEN CASE WHEN o.card_id IS NULL THEN 'new'
          WHEN manual.id IS NOT NULL AND manual.deleted_at IS NULL THEN 'link' ELSE 'invalid_override' END
  WHEN h.targets IS NULL THEN 'new'
  WHEN h.targets=1 AND h.exact_identity=1 AND h.contact_match=1 AND found.deleted_at IS NULL THEN 'link'
  ELSE 'needs_review' END AS decision,
 CASE WHEN s.seen>0 THEN existing.id WHEN o.seq IS NOT NULL THEN manual.id ELSE found.id END AS existing_id,
 CASE WHEN s.seen>0 THEN existing.lock_version WHEN o.seq IS NOT NULL THEN manual.lock_version ELSE found.lock_version END AS existing_version,
 h.possible_ids
FROM cm_cards p JOIN cm_files f ON f.card_id=p.id JOIN cm_source_rollup s ON s.seq=p.id
LEFT JOIN cm_match_rollup h ON h.seq=p.id LEFT JOIN cm_choices o ON o.seq=p.id
LEFT JOIN emcore_business_cards existing ON existing.id=s.first_card
LEFT JOIN emcore_business_cards found ON found.id=h.card_id
LEFT JOIN emcore_business_cards manual ON manual.id=o.card_id;

-- Do not link two proposed identities to the same existing card implicitly.
CREATE TEMPORARY TABLE cm_repeated_target AS
SELECT existing_id FROM cm_decisions WHERE decision='link' GROUP BY existing_id HAVING COUNT(*)>1;
UPDATE cm_decisions d JOIN cm_repeated_target r ON r.existing_id=d.existing_id
SET d.decision='needs_review' WHERE d.decision='link';

-- Fingerprint the decisions, target IDs/versions and selected new filenames.
SELECT SHA2(CONCAT(@emcore_cm_package, '|', GROUP_CONCAT(
  CONCAT_WS(':',seq,decision,COALESCE(existing_id,0),COALESCE(existing_version,0),
      IF(decision='new',stored_filename,''),COALESCE(possible_ids,'')) ORDER BY seq SEPARATOR '|')),256)
INTO @emcore_cm_plan FROM cm_decisions;
