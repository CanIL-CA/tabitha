-- Drops the per-step workflow columns that 0007's events replaced. It goes to production right after the
-- code that stops reading them has deployed.
-- Until that deploy, the old code kept writing steps only to the old columns, so first copy any step
-- missing from the events (the unique indexes skip the ones 0007 already copied), then work each
-- change's status out from its now complete events.
-- TBTA doesn't read Changes or How_To_Changes, so this is a MINOR bump.

INSERT OR IGNORE INTO Change_Events (change_id, event, user_id, date)
SELECT id, 'suggested', suggested_by_id, suggested_date FROM Changes WHERE suggested_date IS NOT NULL
UNION ALL
SELECT id, 'approved', approved_by_id, approved_date FROM Changes WHERE approved_date IS NOT NULL
UNION ALL
SELECT id, 'applied', NULL, applied_date FROM Changes WHERE applied_date IS NOT NULL
ORDER BY 4, 1;

UPDATE Changes SET status = CASE
	WHEN EXISTS (SELECT 1 FROM Change_Events WHERE change_id = Changes.id AND event = 'applied') THEN 'applied'
	WHEN EXISTS (SELECT 1 FROM Change_Events WHERE change_id = Changes.id AND event = 'rejected') THEN 'rejected'
	WHEN EXISTS (SELECT 1 FROM Change_Events WHERE change_id = Changes.id AND event = 'approved') THEN 'approved'
	ELSE 'suggested'
END;

ALTER TABLE Changes DROP COLUMN suggested_by_id;
ALTER TABLE Changes DROP COLUMN suggested_date;
ALTER TABLE Changes DROP COLUMN approved_by_id;
ALTER TABLE Changes DROP COLUMN approved_date;
ALTER TABLE Changes DROP COLUMN applied_date;

INSERT OR IGNORE INTO How_To_Change_Events (change_id, event, user_id, date)
SELECT id, 'suggested', suggested_by_id, suggested_date FROM How_To_Changes WHERE suggested_date IS NOT NULL
UNION ALL
SELECT id, 'approved', approved_by_id, approved_date FROM How_To_Changes WHERE approved_date IS NOT NULL
ORDER BY 4, 1;

UPDATE How_To_Changes SET status = CASE
	WHEN EXISTS (SELECT 1 FROM How_To_Change_Events WHERE change_id = How_To_Changes.id AND event = 'rejected') THEN 'rejected'
	WHEN EXISTS (SELECT 1 FROM How_To_Change_Events WHERE change_id = How_To_Changes.id AND event = 'approved') THEN 'approved'
	ELSE 'suggested'
END;

ALTER TABLE How_To_Changes DROP COLUMN suggested_by_id;
ALTER TABLE How_To_Changes DROP COLUMN suggested_date;
ALTER TABLE How_To_Changes DROP COLUMN approved_by_id;
ALTER TABLE How_To_Changes DROP COLUMN approved_date;

UPDATE Version SET version = '4.6.0';
