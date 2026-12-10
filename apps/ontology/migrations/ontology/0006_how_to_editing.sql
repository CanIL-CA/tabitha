-- How-to entries are edited in the app instead of the how-to Google Sheet (#247).
-- Each entry gets its own id, since stem, sense and part of speech don't identify one: a concept can
-- have several entries, one per structure. SQLite can't add a primary key to a table, so the table is
-- rebuilt.
-- The rebuild leaves out ontology_status and level: whether a term is in the Ontology, and its level,
-- come from its concept. The Sheet tracked them for terms that weren't in the Ontology yet.
-- TBTA doesn't read Complex_Terms. Adding a table is a MINOR bump.
CREATE TABLE Complex_Terms_new (
	id						INTEGER PRIMARY KEY,
	stem					TEXT,
	sense					TEXT,
	part_of_speech		TEXT,
	structure			TEXT,
	pairing				TEXT,
	explication			TEXT,
	notes					TEXT
);

INSERT INTO Complex_Terms_new (stem, sense, part_of_speech, structure, pairing, explication, notes)
SELECT stem, sense, part_of_speech, structure, pairing, explication, notes
FROM Complex_Terms
ORDER BY rowid;

DROP TABLE Complex_Terms;
ALTER TABLE Complex_Terms_new RENAME TO Complex_Terms;
CREATE INDEX idx_complex_terms_stem ON Complex_Terms (stem COLLATE NOCASE);

-- Suggested and applied edits to how-to entries, kept apart from the concept edits in Changes.
-- An approved edit is applied straight away, so approved_date is also when it was applied.
CREATE TABLE How_To_Changes (
	id						INTEGER PRIMARY KEY,
	how_to_id			INTEGER,				-- the entry changed; for a create, set once it's applied
	stem					TEXT NOT NULL,		-- the entry's stem, sense, part of speech and structure when the change was recorded
	sense					TEXT NOT NULL,
	part_of_speech		TEXT NOT NULL,
	structure			TEXT NOT NULL,
	action				TEXT NOT NULL,		-- create, update or delete
	data					TEXT NOT NULL,		-- JSON: each changed field's old and new value
	suggested_by_id	INTEGER,
	suggested_date		TEXT,
	approved_by_id		INTEGER,
	approved_date		TEXT
);

UPDATE Version SET version = '4.4.0';
