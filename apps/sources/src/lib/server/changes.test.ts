import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import type { NewSourceChange } from '#lib/types.js'
import { apply_single_change_directly, get_change_diff_encodings } from './changes'

// The tables a single change reads and writes, as the Sources migration builds them
// (tools/databases/migrations/sources/schema.ts), with one verse and a 1.3 Version row.
const SOURCES_SCHEMA = `
	CREATE TABLE Sources (type TEXT NOT NULL, id_primary TEXT NOT NULL, id_secondary INTEGER NOT NULL, id_tertiary INTEGER NOT NULL, phase_1_encoding TEXT NOT NULL, semantic_encoding TEXT NOT NULL, status TEXT NOT NULL, notes TEXT NOT NULL, examples_rules_version REAL) STRICT;
	CREATE TABLE Changes (id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, id_primary TEXT NOT NULL, id_secondary INTEGER NOT NULL, id_tertiary INTEGER NOT NULL, phase_1_encoding TEXT, semantic_encoding TEXT, notes TEXT, saved_date TEXT NOT NULL) STRICT;
	CREATE TABLE ChangeBatches (id INTEGER PRIMARY KEY, name TEXT NOT NULL, comment TEXT NOT NULL, base_version TEXT NOT NULL, user_id INTEGER NOT NULL, suggested_date TEXT, approved_by_id INTEGER, approved_date TEXT, applied_date TEXT, version TEXT) STRICT;
	CREATE TABLE Version (version TEXT NOT NULL, ontology_version TEXT) STRICT;
	INSERT INTO Sources VALUES ('Bible', 'Genesis', 1, 1, 'old phase 1', 'old encoding', '', '', 1.04);
	INSERT INTO Version VALUES ('1.3.0', '4.5.0');
`

// D1 is the one true boundary: this stands in for a session over an in-memory SQLite database.
// Like D1, a batch runs as one transaction on one connection.
function create_test_db(schema: string): { db: D1DatabaseSession, query: <T>(sql: string) => T[] } {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec(schema)

	function statement({ sql, params = [] }: { sql: string, params?: SQLInputValue[] }) {
		return {
			sql,
			params,
			bind: (...bound: SQLInputValue[]) => statement({ sql, params: bound }),
			first: async (column?: string) => {
				const row = sqlite.prepare(sql).get(...params) as Record<string, unknown> | undefined
				return (column && row ? row[column] : row) ?? null
			},
			all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
			run: async () => run({ sql, params }),
		}
	}

	function run({ sql, params }: { sql: string, params: SQLInputValue[] }) {
		return { results: sqlite.prepare(sql).all(...params) }
	}

	async function batch(statements: { sql: string, params: SQLInputValue[] }[]) {
		sqlite.exec('BEGIN')
		try {
			const results = statements.map(run)
			sqlite.exec('COMMIT')
			return results
		} catch (error) {
			sqlite.exec('ROLLBACK')
			throw error
		}
	}

	return {
		db: { prepare: (sql: string) => statement({ sql }), batch } as unknown as D1DatabaseSession,
		query: <T>(sql: string) => sqlite.prepare(sql).all() as T[],
	}
}

const CHANGE: NewSourceChange = {
	reference: { type: 'Bible', id_primary: 'Genesis', id_secondary: 1, id_tertiary: 1 },
	phase_1_encoding: 'new phase 1',
	semantic_encoding: 'new encoding',
	notes: '',
	batch_name: 'Genesis 1:1',
	batch_comment: '',
	user_id: 7,
}

describe('apply_single_change_directly', () => {
	it('records the live Ontology version with the new data version, for TBTA to compare with its own', async () => {
		const sources = create_test_db(SOURCES_SCHEMA)
		const ontology = create_test_db("CREATE TABLE Version (version TEXT); INSERT INTO Version VALUES ('4.6.1')")

		await apply_single_change_directly({ db: sources.db, ontology_db: ontology.db, change: CHANGE })

		expect(sources.query('SELECT * FROM Version')).toEqual([{ version: '1.3.1', ontology_version: '4.6.1' }])
		expect(sources.query('SELECT semantic_encoding FROM Sources')).toEqual([{ semantic_encoding: 'new encoding' }])
	})

	it("marks the verse's examples as needing a rebuild", async () => {
		const sources = create_test_db(SOURCES_SCHEMA)
		const ontology = create_test_db("CREATE TABLE Version (version TEXT); INSERT INTO Version VALUES ('4.6.1')")

		await apply_single_change_directly({ db: sources.db, ontology_db: ontology.db, change: CHANGE })

		expect(sources.query('SELECT examples_rules_version FROM Sources')).toEqual([{ examples_rules_version: null }])
	})

	it("applies nothing when the live Ontology's version can't be read", async () => {
		const sources = create_test_db(SOURCES_SCHEMA)
		const ontology = create_test_db('CREATE TABLE Version (version TEXT)')

		await expect(apply_single_change_directly({ db: sources.db, ontology_db: ontology.db, change: CHANGE })).rejects.toThrow("Couldn't read the live Ontology's version.")

		expect(sources.query('SELECT * FROM Version')).toEqual([{ version: '1.3.0', ontology_version: '4.5.0' }])
		expect(sources.query('SELECT semantic_encoding FROM Sources')).toEqual([{ semantic_encoding: 'old encoding' }])
		expect(sources.query('SELECT id FROM ChangeBatches')).toEqual([])
	})
})

describe('get_change_diff_encodings', () => {
	const REFERENCE = CHANGE.reference

	// Batch 1 was saved first but applied last; batch 3 is saved but not applied; batch 4 failed to apply.
	const SEED_CHANGES = `
		INSERT INTO ChangeBatches (id, name, comment, base_version, user_id, applied_date, version) VALUES
			(1, 'applied last', '', '1.3.0', 7, '2026-03-01', '1.3.2'),
			(2, 'applied first', '', '1.3.0', 7, '2026-02-01', '1.3.1'),
			(3, 'not applied', '', '1.3.0', 7, NULL, NULL),
			(4, 'failed', '', '1.3.0', 7, NULL, 'Failed');
		INSERT INTO Changes (batch_id, id_primary, id_secondary, id_tertiary, phase_1_encoding, semantic_encoding, notes, saved_date) VALUES
			(1, 'Genesis', 1, 1, 'p1 one', 'encoding one', '', '2026-01-01'),
			(2, 'Genesis', 1, 1, 'p1 two', 'encoding two', '', '2026-01-02'),
			(3, 'Genesis', 1, 1, 'p1 three', 'encoding three', '', '2026-01-03'),
			(4, 'Genesis', 1, 1, 'p1 four', 'encoding four', '', '2026-01-04');
	`

	const previous_semantic_encoding = async (batch_id: number) => {
		const sources = create_test_db(SOURCES_SCHEMA + SEED_CHANGES)
		const result = await get_change_diff_encodings({ db: sources.db, reference: REFERENCE, batch_id })
		return result?.previous?.semantic_encoding ?? null
	}

	it('compares against the change applied before it, even when that change was saved later', async () => {
		expect(await previous_semantic_encoding(1)).toBe('encoding two')
	})

	it("has no previous encodings for the verse's first applied change", async () => {
		expect(await previous_semantic_encoding(2)).toBeNull()
	})

	it('compares a change that is not applied yet against the latest applied change', async () => {
		expect(await previous_semantic_encoding(3)).toBe('encoding one')
		expect(await previous_semantic_encoding(4)).toBe('encoding one')
	})

	it('returns the change itself as current', async () => {
		const sources = create_test_db(SOURCES_SCHEMA + SEED_CHANGES)

		const result = await get_change_diff_encodings({ db: sources.db, reference: REFERENCE, batch_id: 1 })
		expect(result?.current).toEqual({ phase_1_encoding: 'p1 one', semantic_encoding: 'encoding one' })
	})

	it('finds nothing for a batch that did not change the verse', async () => {
		const sources = create_test_db(SOURCES_SCHEMA + SEED_CHANGES)

		expect(await get_change_diff_encodings({ db: sources.db, reference: REFERENCE, batch_id: 99 })).toBeUndefined()
	})
})
