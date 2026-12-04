import Database from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { expected_lookup_rows, load_examples, lookup_rows_sql, missing_lookup_rows, primary_lookup_id, type LookupRow } from './load'

const BIBLE_ROWS: LookupRow[] = [
	{ type: 'Bible', id: 1, name: 'Genesis' },
	{ type: 'Bible', id: 2, name: 'Exodus' },
]

// Grammar Introduction, Noun Phrases 1:1
const JOHN_WALKED = '~\\wd ~\\tg c-IDp00NNNNNNPNNNNNN.............~\\lu {~\\wd ~\\tg n-SAN.N........~\\lu (~\\wd ~\\tg N-1A1SDAnK3NN........~\\lu John~\\wd ~\\tg ~\\lu )~\\wd ~\\tg v-S.....~\\lu (~\\wd ~\\tg V-1ArUINAN...........~\\lu walk~\\wd ~\\tg ~\\lu )~\\wd ~\\tg .-~\\lu .~\\wd ~\\tg ~\\lu }~|AJohn|||||||||||||||||||||||||||||||||||'

function ontology_with({ rows }: { rows: LookupRow[] }): Database {
	const db = new Database(':memory:')
	db.run('CREATE TABLE Reference_Primary_Lookup (type TEXT, id INTEGER, name TEXT)')
	db.run('CREATE TABLE Concepts (stem TEXT, sense TEXT, part_of_speech TEXT, occurrences INTEGER, level INTEGER)')
	db.run('CREATE TABLE Exhaustive_Examples (concept_stem TEXT, concept_sense TEXT, concept_part_of_speech TEXT, ref_type TEXT, ref_id_primary INTEGER, ref_id_secondary INTEGER, ref_id_tertiary INTEGER, context_json TEXT)')
	db.run(`INSERT INTO Concepts VALUES ('John', 'A', 'Noun', 0, 1), ('walk', 'A', 'Verb', 0, 1)`)
	for (const { type, id, name } of rows) db.run('INSERT INTO Reference_Primary_Lookup VALUES (?, ?, ?)', [type, id, name])
	return db
}

function sources_with({ rows }: { rows: [type: string, id_primary: string, semantic_encoding: string][] }): Database {
	const db = new Database(':memory:')
	db.run('CREATE TABLE Sources (type TEXT NOT NULL, id_primary TEXT NOT NULL, id_secondary INTEGER NOT NULL, id_tertiary INTEGER NOT NULL, semantic_encoding TEXT NOT NULL)')
	for (const [type, id_primary, semantic_encoding] of rows) db.run('INSERT INTO Sources VALUES (?, ?, 1, 1, ?)', [type, id_primary, semantic_encoding])
	return db
}

function lookup_rows(db: Database): LookupRow[] {
	return db.query<LookupRow, []>('SELECT type, id, name FROM Reference_Primary_Lookup ORDER BY type, id').all()
}

describe('primary_lookup_id', () => {
	it.each([
		['Bible', 'Genesis', 1],
		['GrammarIntroduction', 'Nouns', 1],
		['CommunityDevelopmentTexts', "Kande's Story", 2],
	])('gives %s %s its TBTA id %d', (type, id_primary, id) => {
		expect(primary_lookup_id({ type, id_primary })).toBe(id)
	})

	it('has no id for a primary TBTA does not list', () => {
		expect(primary_lookup_id({ type: 'GrammarIntroduction', id_primary: 'NounPhrases' })).toBeUndefined()
	})
})

describe('expected_lookup_rows', () => {
	it('lists every primary of every source text once per text', () => {
		const rows = expected_lookup_rows()
		const keys = rows.map(({ type, id }) => `${type}|${id}`)

		expect(new Set(keys).size).toBe(rows.length)
		expect(rows).toContainEqual({ type: 'Bible', id: 66, name: 'Revelation' })
		expect(rows).toContainEqual({ type: 'GrammarIntroduction', id: 7, name: 'Noun Phrases' })
		expect(rows).toContainEqual({ type: 'CommunityDevelopmentTexts', id: 3, name: 'Avian Influenza' })
	})
})

describe('missing_lookup_rows', () => {
	it('treats the same id in another source text as a different primary', () => {
		const missing = missing_lookup_rows({
			existing: BIBLE_ROWS,
			expected: [...BIBLE_ROWS, { type: 'GrammarIntroduction', id: 1, name: 'Nouns' }],
		})

		expect(missing).toEqual([{ type: 'GrammarIntroduction', id: 1, name: 'Nouns' }])
	})
})

describe('lookup_rows_sql', () => {
	it('adds a row once, however many times the statements run', () => {
		const live = ontology_with({ rows: BIBLE_ROWS })
		const sql = lookup_rows_sql([...BIBLE_ROWS, { type: 'GrammarIntroduction', id: 1, name: 'Nouns' }])

		live.run(sql)
		live.run(sql)

		expect(lookup_rows(live)).toEqual([...BIBLE_ROWS, { type: 'GrammarIntroduction', id: 1, name: 'Nouns' }])
	})

	it('keeps a name with an apostrophe whole', () => {
		const live = ontology_with({ rows: [] })

		live.run(lookup_rows_sql([{ type: 'CommunityDevelopmentTexts', id: 2, name: "Kande's Story" }]))

		expect(lookup_rows(live)).toEqual([{ type: 'CommunityDevelopmentTexts', id: 2, name: "Kande's Story" }])
	})
})

describe('load_examples', () => {
	it('records a Grammar Introduction example under its TBTA section id', async () => {
		const db_ontology = ontology_with({ rows: BIBLE_ROWS })

		await load_examples({
			db_ontology,
			db_sources: [sources_with({ rows: [['GrammarIntroduction', 'Noun Phrases', JOHN_WALKED]] })],
			db_sources_complex: sources_with({ rows: [] }),
		})

		const examples = db_ontology.query('SELECT concept_stem, ref_type, ref_id_primary FROM Exhaustive_Examples ORDER BY concept_stem').all()
		expect(examples).toEqual([
			{ concept_stem: 'John', ref_type: 'GrammarIntroduction', ref_id_primary: 7 },
			{ concept_stem: 'walk', ref_type: 'GrammarIntroduction', ref_id_primary: 7 },
		])
		expect(lookup_rows(db_ontology)).toContainEqual({ type: 'GrammarIntroduction', id: 7, name: 'Noun Phrases' })
	})

	it('counts only Bible examples in occurrences', async () => {
		const db_ontology = ontology_with({ rows: BIBLE_ROWS })

		await load_examples({
			db_ontology,
			db_sources: [
				sources_with({ rows: [['Bible', 'Genesis', JOHN_WALKED]] }),
				sources_with({ rows: [['GrammarIntroduction', 'Noun Phrases', JOHN_WALKED]] }),
			],
			db_sources_complex: sources_with({ rows: [] }),
		})

		expect(db_ontology.query('SELECT COUNT(*) AS count FROM Exhaustive_Examples WHERE concept_stem = ?').get('John')).toEqual({ count: 2 })
		expect(db_ontology.query('SELECT occurrences FROM Concepts WHERE stem = ?').get('John')).toEqual({ occurrences: 1 })
	})

	it('skips a primary TBTA does not list rather than guessing an id', async () => {
		const db_ontology = ontology_with({ rows: BIBLE_ROWS })

		await load_examples({
			db_ontology,
			db_sources: [sources_with({ rows: [['GrammarIntroduction', 'NounPhrases', JOHN_WALKED]] })],
			db_sources_complex: sources_with({ rows: [] }),
		})

		expect(db_ontology.query('SELECT COUNT(*) AS count FROM Exhaustive_Examples').get()).toEqual({ count: 0 })
	})
})
