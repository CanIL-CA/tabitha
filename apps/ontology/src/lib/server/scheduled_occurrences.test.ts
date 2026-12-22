import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { parse_occurrences_request, replace_occurrences } from './scheduled_occurrences'

// D1 is the one true boundary: this stands in for a session over an in-memory SQLite database.
// Like D1, a batch runs as one transaction and reports each statement's changes.
function create_ontology({ concepts }: { concepts: [stem: string, sense: string, part_of_speech: string, occurrences: number][] }) {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec('CREATE TABLE Concepts (stem TEXT NOT NULL, sense TEXT NOT NULL, part_of_speech TEXT NOT NULL, occurrences INTEGER NOT NULL)')
	for (const concept of concepts) sqlite.prepare('INSERT INTO Concepts VALUES (?, ?, ?, ?)').run(...concept)

	type Statement = { sql: string, params: SQLInputValue[] }
	const statement = ({ sql, params = [] }: { sql: string, params?: SQLInputValue[] }): Statement & { bind: (...bound: SQLInputValue[]) => Statement } =>
		({ sql, params, bind: (...bound: SQLInputValue[]) => statement({ sql, params: bound }) })
	const db = {
		prepare: (sql: string) => statement({ sql }),
		batch: async (statements: Statement[]) => {
			sqlite.exec('BEGIN')
			try {
				const results = statements.map(({ sql, params }) => ({ meta: { changes: Number(sqlite.prepare(sql).run(...params).changes) } }))
				sqlite.exec('COMMIT')
				return results
			} catch (error) {
				sqlite.exec('ROLLBACK')
				throw error
			}
		},
	} as unknown as D1DatabaseSession

	const occurrences = () => Object.fromEntries((sqlite.prepare('SELECT stem, sense, part_of_speech, occurrences FROM Concepts').all() as { stem: string, sense: string, part_of_speech: string, occurrences: number }[])
		.map(({ stem, sense, part_of_speech, occurrences: count }) => [`${stem}-${sense} (${part_of_speech})`, count]))

	return { db, occurrences }
}

describe('parse_occurrences_request', () => {
	const LOVE = { stem: 'love', sense: 'A', part_of_speech: 'Verb', occurrences: 12 }

	it('accepts a list of concepts with their counts', () => {
		expect(parse_occurrences_request({ occurrences: [LOVE] })).toEqual({ occurrences: [LOVE] })
	})

	it.each([
		['no body', null],
		['a body without occurrences', {}],
		['an empty list, which would set every concept to 0', { occurrences: [] }],
		['an entry without a sense', { occurrences: [{ ...LOVE, sense: undefined }] }],
		['a count of 0, which Sources never sends', { occurrences: [{ ...LOVE, occurrences: 0 }] }],
		['a fractional count', { occurrences: [{ ...LOVE, occurrences: 1.5 }] }],
		['a count given as text', { occurrences: [{ ...LOVE, occurrences: '12' }] }],
	])('refuses %s', (_, body) => {
		expect(parse_occurrences_request(body)).toHaveProperty('error')
	})
})

describe('replace_occurrences', () => {
	it("sets each concept it is sent to its count, and every other concept's to 0", async () => {
		const { db, occurrences } = create_ontology({ concepts: [['love', 'A', 'Verb', 3], ['love', 'B', 'Verb', 7], ['God', 'A', 'Noun', 900]] })

		await replace_occurrences({ db, occurrences: [{ stem: 'love', sense: 'A', part_of_speech: 'Verb', occurrences: 12 }, { stem: 'God', sense: 'A', part_of_speech: 'Noun', occurrences: 950 }] })

		expect(occurrences()).toEqual({ 'love-A (Verb)': 12, 'love-B (Verb)': 0, 'God-A (Noun)': 950 })
	})

	it('tells a concept apart by its sense and part of speech', async () => {
		const { db, occurrences } = create_ontology({ concepts: [['love', 'A', 'Verb', 0], ['love', 'A', 'Noun', 0]] })

		await replace_occurrences({ db, occurrences: [{ stem: 'love', sense: 'A', part_of_speech: 'Noun', occurrences: 4 }] })

		expect(occurrences()).toEqual({ 'love-A (Verb)': 0, 'love-A (Noun)': 4 })
	})

	it('reports how many concepts it counted, leaving out examples of concepts the Ontology lacks', async () => {
		const { db } = create_ontology({ concepts: [['love', 'A', 'Verb', 0]] })

		const result = await replace_occurrences({ db, occurrences: [{ stem: 'love', sense: 'A', part_of_speech: 'Verb', occurrences: 2 }, { stem: 'Abiram', sense: 'A', part_of_speech: 'Noun', occurrences: 3 }] })

		expect(result).toEqual({ counted_concepts: 1 })
	})
})
