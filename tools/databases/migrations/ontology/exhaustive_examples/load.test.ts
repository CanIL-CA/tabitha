import Database from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { lookup_rows_sql, missing_lookup_rows, register_primaries, type LookupRow } from './load'

const BIBLE_ROWS: LookupRow[] = [
	{ type: 'Bible', id: 1, name: 'Genesis' },
	{ type: 'Bible', id: 2, name: 'Exodus' },
]

function ontology_with({ rows }: { rows: LookupRow[] }): Database {
	const db = new Database(':memory:')
	db.run('CREATE TABLE Reference_Primary_Lookup (type TEXT, id INTEGER, name TEXT)')
	for (const { type, id, name } of rows) db.run('INSERT INTO Reference_Primary_Lookup VALUES (?, ?, ?)', [type, id, name])
	return db
}

function sources_with({ rows }: { rows: [type: string, id_primary: string, semantic_encoding: string][] }): Database {
	const db = new Database(':memory:')
	db.run('CREATE TABLE Sources (type TEXT NOT NULL, id_primary TEXT NOT NULL, id_secondary INTEGER NOT NULL, id_tertiary INTEGER NOT NULL, semantic_encoding TEXT NOT NULL)')
	rows.forEach(([type, id_primary, semantic_encoding], index) => {
		db.run('INSERT INTO Sources VALUES (?, ?, 1, ?, ?)', [type, id_primary, index + 1, semantic_encoding])
	})
	return db
}

function lookup_rows(db: Database): LookupRow[] {
	return db.query<LookupRow, []>('SELECT type, id, name FROM Reference_Primary_Lookup ORDER BY id').all()
}

describe('missing_lookup_rows', () => {
	it('numbers new primaries after the highest existing id, in source order', () => {
		const missing = missing_lookup_rows({
			existing: BIBLE_ROWS,
			primaries: [
				{ type: 'GrammarIntroduction', id_primary: 'Clauses' },
				{ type: 'GrammarIntroduction', id_primary: 'Nouns' },
			],
		})

		expect(missing).toEqual([
			{ type: 'GrammarIntroduction', id: 3, name: 'Clauses' },
			{ type: 'GrammarIntroduction', id: 4, name: 'Nouns' },
		])
	})

	it('leaves primaries the Ontology already has alone, so their ids stay put', () => {
		const missing = missing_lookup_rows({
			existing: BIBLE_ROWS,
			primaries: [{ type: 'Bible', id_primary: 'Exodus' }, { type: 'Bible', id_primary: 'Genesis' }],
		})

		expect(missing).toEqual([])
	})

	it('treats the same name in two source texts as two primaries', () => {
		const missing = missing_lookup_rows({
			existing: [],
			primaries: [{ type: 'GrammarIntroduction', id_primary: 'Verbs' }, { type: 'CommunityDevelopmentTexts', id_primary: 'Verbs' }],
		})

		expect(missing.map(({ type, id }) => [type, id])).toEqual([['GrammarIntroduction', 1], ['CommunityDevelopmentTexts', 2]])
	})

	it('adds a primary listed more than once a single time', () => {
		const missing = missing_lookup_rows({
			existing: [],
			primaries: [{ type: 'GrammarIntroduction', id_primary: 'Verbs' }, { type: 'GrammarIntroduction', id_primary: 'Verbs' }],
		})

		expect(missing).toHaveLength(1)
	})
})

describe('lookup_rows_sql', () => {
	it('adds a row once, however many times the statements run', () => {
		const live = ontology_with({ rows: BIBLE_ROWS })
		const sql = lookup_rows_sql([...BIBLE_ROWS, { type: 'GrammarIntroduction', id: 3, name: 'Clauses' }])

		live.run(sql)
		live.run(sql)

		expect(lookup_rows(live)).toEqual([...BIBLE_ROWS, { type: 'GrammarIntroduction', id: 3, name: 'Clauses' }])
	})

	it('keeps a name with an apostrophe whole', () => {
		const live = ontology_with({ rows: [] })

		live.run(lookup_rows_sql([{ type: 'CommunityDevelopmentTexts', id: 1, name: "Kande's Story" }]))

		expect(lookup_rows(live)).toEqual([{ type: 'CommunityDevelopmentTexts', id: 1, name: "Kande's Story" }])
	})
})

describe('register_primaries', () => {
	it('adds the primaries of every source text and returns what it added', () => {
		const db_ontology = ontology_with({ rows: BIBLE_ROWS })
		const db_sources = [
			sources_with({ rows: [['Bible', 'Genesis', 'x'], ['Bible', 'Exodus', 'x']] }),
			sources_with({ rows: [['GrammarIntroduction', 'Clauses', 'x'], ['GrammarIntroduction', 'Clauses', 'x'], ['GrammarIntroduction', 'Nouns', 'x']] }),
			sources_with({ rows: [['CommunityDevelopmentTexts', 'Kande', 'x']] }),
		]

		const added = register_primaries({ db_ontology, db_sources })

		expect(added.map(({ name }) => name)).toEqual(['Clauses', 'Nouns', 'Kande'])
		expect(lookup_rows(db_ontology).map(({ type, id, name }) => `${type} ${id} ${name}`)).toEqual([
			'Bible 1 Genesis',
			'Bible 2 Exodus',
			'GrammarIntroduction 3 Clauses',
			'GrammarIntroduction 4 Nouns',
			'CommunityDevelopmentTexts 5 Kande',
		])
	})

	it('keeps the same ids when run again on the result', () => {
		const db_ontology = ontology_with({ rows: BIBLE_ROWS })
		const db_sources = [sources_with({ rows: [['GrammarIntroduction', 'Clauses', 'x']] })]
		register_primaries({ db_ontology, db_sources })
		const after_first_run = lookup_rows(db_ontology)

		const added = register_primaries({ db_ontology, db_sources })

		expect(added).toEqual([])
		expect(lookup_rows(db_ontology)).toEqual(after_first_run)
	})

	it('skips a primary that has no encoded rows, since it can have no examples', () => {
		const db_ontology = ontology_with({ rows: BIBLE_ROWS })
		const db_sources = [sources_with({ rows: [['GrammarIntroduction', 'Clauses', ''], ['GrammarIntroduction', 'Nouns', 'x']] })]

		register_primaries({ db_ontology, db_sources })

		expect(lookup_rows(db_ontology).map(({ name }) => name)).toEqual(['Genesis', 'Exodus', 'Nouns'])
	})
})
