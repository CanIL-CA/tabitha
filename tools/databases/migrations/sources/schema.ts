// A source text's database schema. Bump SOURCES_SCHEMA_VERSION with any change here: the plan fully
// rebuilds a text whose prior output has a different MAJOR.MINOR (see ../schema_version.ts).
// New tables and columns go in apps/sources/migrations/sources instead, applied on top of this schema.
export const SOURCES_SCHEMA_VERSION = '1.3'

// The shared Version table (../schema_version.ts) plus the Ontology version the encodings need, for
// TBTA to warn when its own Ontology is older (#341). It's the live Ontology's version whenever the
// encodings were last written, a safe minimum: the live version only goes up, so it can't be below
// what the encodings use, though it can be above it.
export const CREATE_SOURCES_VERSION_TABLE = `
	CREATE TABLE IF NOT EXISTS Version (
		version				TEXT NOT NULL,
		ontology_version	TEXT
	) STRICT
`

// One row per verse (or the equivalent unit of a non-Bible text). How a reference reads, such as a
// bridged verse, is a display concern; the data keeps chapter and verse as numbers.
export const CREATE_SOURCES_TABLE = `
	CREATE TABLE IF NOT EXISTS Sources (
		type					TEXT NOT NULL,		-- the source text: Bible, GrammarIntroduction, CommunityDevelopmentTexts
		id_primary			TEXT NOT NULL,		-- for the Bible, the book name, e.g. Genesis
		id_secondary		INTEGER NOT NULL,	-- for the Bible, the chapter, e.g. 1
		id_tertiary			INTEGER NOT NULL,	-- for the Bible, the verse, e.g. 1
		phase_1_encoding	TEXT NOT NULL,		-- empty when not yet written
		semantic_encoding	TEXT NOT NULL,		-- empty when not yet encoded
		status				TEXT NOT NULL,		-- the verse's workflow status; empty for texts without status data
		notes					TEXT NOT NULL,
		UNIQUE (type, id_primary, id_secondary, id_tertiary)
	) STRICT
`

export const CREATE_CHAPTER_STATUS_TABLE = `
	CREATE TABLE IF NOT EXISTS ChapterStatus (
		type			TEXT NOT NULL,		-- the source text: Bible, GrammarIntroduction, CommunityDevelopmentTexts
		id_primary	TEXT NOT NULL,		-- for the Bible, the book name, e.g. Genesis
		id_secondary	INTEGER NOT NULL,	-- for the Bible, the chapter, e.g. 1
		status		TEXT NOT NULL,		-- combined from the chapter's verse statuses
		UNIQUE (type, id_primary, id_secondary)
	) STRICT
`

// Edits to a verse's encoding, grouped into batches that move through suggestion, approval and application.
export const CREATE_CHANGES_TABLE = `
	CREATE TABLE IF NOT EXISTS Changes (
		id						INTEGER PRIMARY KEY,
		batch_id				INTEGER NOT NULL,
		id_primary			TEXT NOT NULL,
		id_secondary		INTEGER NOT NULL,
		id_tertiary			INTEGER NOT NULL,
		phase_1_encoding	TEXT,
		semantic_encoding	TEXT,
		notes					TEXT,
		saved_date			TEXT NOT NULL,
		UNIQUE (batch_id, id_primary, id_secondary, id_tertiary)
	) STRICT
`

export const CREATE_CHANGE_BATCHES_TABLE = `
	CREATE TABLE IF NOT EXISTS ChangeBatches (
		id						INTEGER PRIMARY KEY,
		name					TEXT NOT NULL,
		comment				TEXT NOT NULL,
		base_version		TEXT NOT NULL,
		user_id				INTEGER NOT NULL,	-- never NULL, because we track the 'working' state
		suggested_date		TEXT,		-- NULL if not submitted for approval
		approved_by_id		INTEGER,	-- NULL if not yet approved
		approved_date		TEXT,		-- NULL if not yet approved
		applied_date		TEXT,		-- NULL if not yet applied
		version				TEXT		-- NULL if not yet applied
	) STRICT
`
