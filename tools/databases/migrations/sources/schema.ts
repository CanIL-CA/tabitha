// A source text's database schema. Bump SOURCES_SCHEMA_VERSION with any change here: the plan fully
// rebuilds a text whose prior output has an older version, since copying forward keeps old tables as they were.
export const SOURCES_SCHEMA_VERSION = 1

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
