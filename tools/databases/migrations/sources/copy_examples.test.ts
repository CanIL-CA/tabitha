import { describe, expect, it } from 'bun:test'
import Database from 'bun:sqlite'
import { join } from 'path'
import { BOOK_TOTALS_SQL, count_unmarked_verses_sql, finish_copy_sql, read_book_totals, read_rules_version, replace_book_sql, sources_database_name, split_into_chunks, unmatched_books, type BookTotals } from './copy_examples'
import { CREATE_SOURCES_TABLE, CREATE_SOURCES_VERSION_TABLE } from './schema'

const MIGRATION_SQL = await Bun.file(join(import.meta.dir, '../../../../apps/sources/migrations/sources/0001_add_exhaustive_examples.sql')).text()

// TBTA stores version 1.04 as a 4-byte float, which reads back as this.
const RULES_VERSION = 1.0399999618530273

const GENESIS = 1
const EXODUS = 2

type Example = [stem: string, sense: string, part_of_speech: string, type: string, book: number, chapter: number, verse: number, context_json: string]

const BIBLE_EXAMPLES: Example[] = [
	['God', 'A', 'Noun', 'Bible', GENESIS, 1, 1, '{"Role":"Agent"}'],
	['create', 'A', 'Verb', 'Bible', GENESIS, 1, 1, `{"Patient":"God's people"}`],
	['create', 'A', 'Verb', 'Bible', GENESIS, 1, 1, `{"Patient":"God's people"}`],
	['Moses', 'A', 'Noun', 'Bible', EXODUS, 2, 10, '{}'],
]
const GRAMMAR_EXAMPLES: Example[] = [
	['walk', 'A', 'Verb', 'GrammarIntroduction', GENESIS, 1, 1, '{}'],
]

/** The Ontology's table, which holds every text's examples. */
function ontology_db(examples: Example[]): Database {
	const db = new Database(':memory:')
	db.run(`
		CREATE TABLE Exhaustive_Examples (
			concept_stem TEXT, concept_sense TEXT, concept_part_of_speech TEXT,
			ref_type TEXT, ref_id_primary INTEGER, ref_id_secondary INTEGER, ref_id_tertiary INTEGER,
			context_json TEXT
		)
	`)
	for (const example of examples) db.run('INSERT INTO Exhaustive_Examples VALUES (?, ?, ?, ?, ?, ?, ?, ?)', example)
	return db
}

/** A migration run's Sources database, with the D1 migration applied. */
function bible_db(): Database {
	const db = new Database(':memory:')
	db.run(CREATE_SOURCES_TABLE)
	db.run(CREATE_SOURCES_VERSION_TABLE)
	db.run("INSERT INTO Version VALUES ('1.3.7', '4.6.1')")
	db.run(MIGRATION_SQL)
	return db
}

function copy_books({ db_ontology, db_bible, books }: { db_ontology: Database, db_bible: Database, books: number[] }) {
	for (const book of books) db_bible.run(replace_book_sql({ db_ontology, text: 'Bible', book }))
}

/** The examples as a Sources database stores them, where the database itself says which text they're from. */
const without_type = (examples: Example[]) => examples.map(([stem, sense, part_of_speech, _type, ...rest]) => [stem, sense, part_of_speech, ...rest])

const all_examples = (db: Database) => db.query('SELECT * FROM Exhaustive_Examples ORDER BY rowid').values()

const find_unmatched = ({ db_ontology, db_bible }: { db_ontology: Database, db_bible: Database }) => unmatched_books({
	expected: read_book_totals({ db_ontology, text: 'Bible' }),
	actual: db_bible.query<BookTotals, []>(`${BOOK_TOTALS_SQL} GROUP BY ref_id_primary`).all(),
})

describe('the examples migration', () => {
	it('raises the schema version and keeps the Ontology version the encodings need', () => {
		expect(bible_db().query('SELECT * FROM Version').all()).toEqual([{ version: '1.4.0', ontology_version: '4.6.1' }])
	})
})

describe('marking the copied examples as up to date', () => {
	const bible_with_verses = () => {
		const db = bible_db()
		db.run(`
			INSERT INTO Sources (type, id_primary, id_secondary, id_tertiary, phase_1_encoding, semantic_encoding, status, notes)
			VALUES ('Bible', 'Genesis', 1, 1, '', 'encoded', '', ''), ('Bible', 'Genesis', 1, 2, '', '', '', '')
		`)
		return db
	}
	const count_unmarked = (db: Database) => db.query<{ unmarked: number }, []>(count_unmarked_verses_sql(RULES_VERSION)).get()?.unmarked

	it('counts every verse as unmarked before the copy is finished', () => {
		expect(count_unmarked(bible_with_verses())).toBe(2)
	})

	it("marks every verse with the Ontology's exact rules version", () => {
		const db_ontology = new Database(':memory:')
		db_ontology.run('CREATE TABLE Properties (ID INTEGER, ComplexConceptInsertionRulesVersion FLOAT32)')
		db_ontology.run('INSERT INTO Properties VALUES (1, ?)', [RULES_VERSION])
		const db_bible = bible_with_verses()

		db_bible.run(finish_copy_sql(read_rules_version(db_ontology)))

		expect(db_bible.query('SELECT DISTINCT examples_rules_version FROM Sources').all()).toEqual([{ examples_rules_version: RULES_VERSION }])
		expect(count_unmarked(db_bible)).toBe(0)
	})

	it('raises the patch version and keeps the Ontology version the encodings need', () => {
		const db_bible = bible_with_verses()

		db_bible.run(finish_copy_sql(RULES_VERSION))

		expect(db_bible.query('SELECT * FROM Version').all()).toEqual([{ version: '1.4.1', ontology_version: '4.6.1' }])
	})

	it('counts a verse whose examples were built with other rules, or need rebuilding', () => {
		const db_bible = bible_with_verses()
		db_bible.run(finish_copy_sql(RULES_VERSION))

		db_bible.run('UPDATE Sources SET examples_rules_version = 1.03 WHERE id_tertiary = 1')
		expect(count_unmarked(db_bible)).toBe(1)

		db_bible.run('UPDATE Sources SET examples_rules_version = NULL WHERE id_tertiary = 2')
		expect(count_unmarked(db_bible)).toBe(2)
	})

	it('stops when the Ontology has no rules version', () => {
		const db_ontology = new Database(':memory:')
		db_ontology.run('CREATE TABLE Properties (ID INTEGER, ComplexConceptInsertionRulesVersion FLOAT32)')

		expect(() => read_rules_version(db_ontology)).toThrow('rules version')
	})
})

describe('copying examples from the Ontology', () => {
	it("copies every example of the text, repeated ones included, and none of another text's", () => {
		const db_ontology = ontology_db([...BIBLE_EXAMPLES, ...GRAMMAR_EXAMPLES])
		const db_bible = bible_db()

		copy_books({ db_ontology, db_bible, books: find_unmatched({ db_ontology, db_bible }) })

		expect(all_examples(db_bible)).toEqual(without_type(BIBLE_EXAMPLES))
		expect(find_unmatched({ db_ontology, db_bible })).toEqual([])
	})

	it('replaces a half-copied book without repeating its examples', () => {
		const db_ontology = ontology_db(BIBLE_EXAMPLES)
		const db_bible = bible_db()
		db_bible.run('INSERT INTO Exhaustive_Examples VALUES (?, ?, ?, ?, ?, ?, ?)', without_type(BIBLE_EXAMPLES)[0])

		copy_books({ db_ontology, db_bible, books: [GENESIS] })

		expect(all_examples(db_bible)).toEqual(without_type(BIBLE_EXAMPLES.slice(0, 3)))
	})
})

describe('finding the books still to copy', () => {
	const copied = () => {
		const db_ontology = ontology_db(BIBLE_EXAMPLES)
		const db_bible = bible_db()
		copy_books({ db_ontology, db_bible, books: [GENESIS, EXODUS] })
		return { db_ontology, db_bible }
	}

	it('finds every book when nothing has been copied', () => {
		expect(find_unmatched({ db_ontology: ontology_db(BIBLE_EXAMPLES), db_bible: bible_db() })).toEqual([GENESIS, EXODUS])
	})

	it('finds only the book with a missing example', () => {
		const { db_ontology, db_bible } = copied()
		db_bible.run("DELETE FROM Exhaustive_Examples WHERE concept_stem = 'God'")

		expect(find_unmatched({ db_ontology, db_bible })).toEqual([GENESIS])
	})

	it('finds a book with an example at the wrong verse, or with a cut-off context', () => {
		const { db_ontology, db_bible } = copied()
		db_bible.run("UPDATE Exhaustive_Examples SET ref_id_tertiary = 2 WHERE concept_stem = 'God'")
		db_bible.run("UPDATE Exhaustive_Examples SET context_json = '{' WHERE concept_stem = 'Moses'")

		expect(find_unmatched({ db_ontology, db_bible })).toEqual([GENESIS, EXODUS])
	})

	it('finds a book the Ontology has no examples for', () => {
		const { db_ontology, db_bible } = copied()
		db_bible.run("INSERT INTO Exhaustive_Examples VALUES ('Aaron', 'A', 'Noun', 3, 1, 1, '{}')")

		expect(find_unmatched({ db_ontology, db_bible })).toEqual([3])
	})
})

describe('sources_database_name', () => {
	const config_text = `{
		// one database per text
		"d1_databases": [
			{ "binding": "DB_Sources_Bible", "database_name": "Sources_Bible_2027-01-15" },
			{ "binding": "DB_Ontology", "database_name": "Ontology_live" }
		]
	}`

	it("reads the text's database from the config", () => {
		expect(sources_database_name({ config_text, text: 'Bible' })).toBe('Sources_Bible_2027-01-15')
	})

	it('stops when the text has no database', () => {
		expect(() => sources_database_name({ config_text, text: 'GrammarIntroduction' })).toThrow('DB_Sources_GrammarIntroduction')
	})
})

describe('split_into_chunks', () => {
	const INSERT = (value: string) => `INSERT INTO T VALUES('${value}');`
	const SQL = ['DELETE FROM T;', ...['a', 'b', 'c', 'd'].map(INSERT)].join('\n')

	it('keeps small SQL in one piece', () => {
		expect(split_into_chunks({ sql: SQL, max_bytes: 10_000 })).toEqual([SQL])
	})

	it('joins back into the original SQL, however small the pieces', () => {
		const chunks = split_into_chunks({ sql: SQL, max_bytes: 1 })

		expect(chunks.join('\n')).toBe(SQL)
	})

	it('only cuts before an INSERT, so the DELETE stays with the first piece and each piece is whole statements', () => {
		const chunks = split_into_chunks({ sql: SQL, max_bytes: 1 })

		expect(chunks[0]).toContain('DELETE FROM T')
		for (const chunk of chunks.slice(1)) expect(chunk.startsWith('INSERT INTO ')).toBe(true)
	})
})
