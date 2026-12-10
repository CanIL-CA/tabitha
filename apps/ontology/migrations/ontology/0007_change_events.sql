-- Each step in a change's workflow becomes a row in an events table, instead of a pair of columns per
-- step on the change itself (#334). A new kind of step, or a note on one (a suggester's comment, a
-- rejection's reason), then needs no new column, and repeated steps such as edits are kept.
-- Additive, so it goes to production before the code that uses it merges. The code it replaces still
-- writes the old columns until that deploy; 0008 catches up on anything written in between, then drops
-- them. Adding tables is a MINOR bump.

-- Concept changes: suggested, edited, approved, rejected, applied
CREATE TABLE Change_Events (
	id					INTEGER PRIMARY KEY,
	change_id		INTEGER NOT NULL,		-- Changes.id
	event				TEXT NOT NULL,			-- suggested, edited, approved, rejected or applied
	user_id			INTEGER,					-- who took the step; NULL when the app took it (applied)
	date				TEXT NOT NULL,
	note				TEXT						-- the suggester's comment or the reason for a rejection
);
CREATE INDEX idx_change_events_change ON Change_Events (change_id);
-- Every step but an edit happens at most once
CREATE UNIQUE INDEX idx_change_events_once ON Change_Events (change_id, event) WHERE event <> 'edited';

-- Where a change is in its workflow, so finding pending changes needs no look at the events.
-- NULL only until the backfill below (or 0008, for a change recorded before the new code deploys).
ALTER TABLE Changes ADD COLUMN status TEXT;	-- suggested, approved, rejected or applied

INSERT INTO Change_Events (change_id, event, user_id, date)
SELECT id, 'suggested', suggested_by_id, suggested_date FROM Changes WHERE suggested_date IS NOT NULL
UNION ALL
SELECT id, 'approved', approved_by_id, approved_date FROM Changes WHERE approved_date IS NOT NULL
UNION ALL
SELECT id, 'applied', NULL, applied_date FROM Changes WHERE applied_date IS NOT NULL
ORDER BY 4, 1;

UPDATE Changes SET status = CASE
	WHEN applied_date IS NOT NULL THEN 'applied'
	WHEN approved_date IS NOT NULL THEN 'approved'
	ELSE 'suggested'
END;

-- How-to changes: suggested, approved, rejected. An approved how-to change is applied straight away.
CREATE TABLE How_To_Change_Events (
	id					INTEGER PRIMARY KEY,
	change_id		INTEGER NOT NULL,		-- How_To_Changes.id
	event				TEXT NOT NULL,			-- suggested, approved or rejected
	user_id			INTEGER,
	date				TEXT NOT NULL,
	note				TEXT
);
CREATE INDEX idx_how_to_change_events_change ON How_To_Change_Events (change_id);
CREATE UNIQUE INDEX idx_how_to_change_events_once ON How_To_Change_Events (change_id, event);

ALTER TABLE How_To_Changes ADD COLUMN status TEXT;	-- suggested, approved or rejected

INSERT INTO How_To_Change_Events (change_id, event, user_id, date)
SELECT id, 'suggested', suggested_by_id, suggested_date FROM How_To_Changes WHERE suggested_date IS NOT NULL
UNION ALL
SELECT id, 'approved', approved_by_id, approved_date FROM How_To_Changes WHERE approved_date IS NOT NULL
ORDER BY 4, 1;

UPDATE How_To_Changes SET status = CASE WHEN approved_date IS NOT NULL THEN 'approved' ELSE 'suggested' END;

UPDATE Version SET version = '4.5.0';
