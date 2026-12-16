import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { primary_id_index } from '@tabitha/domain/source'
import type { ConceptKey, ContextArguments, Reference } from '@tabitha/types'
import type { ContextArgumentEntry } from './example_context'
import { create_example_statements, merge_base_and_complex_contexts } from './record_occurrences'

function noun(stem: string): ConceptKey {
	return { stem, sense: 'A', part_of_speech: 'Noun' }
}

function verb(stem: string): ConceptKey {
	return { stem, sense: 'A', part_of_speech: 'Verb' }
}

describe('merge_base_and_complex_contexts', () => {
	const sabbath = noun('Sabbath')
	const seventh_day = noun('seventh-day')
	const bless = verb('bless')
	const is_complex = (concept: ConceptKey) => [sabbath, seventh_day, bless].some(({ stem }) => stem === concept.stem)

	it('returns the base contexts as they are when no complex concept is involved', () => {
		const base: ContextArgumentEntry[] = [[noun('God'), { Role: 'Agent' }]]
		const complex: ContextArgumentEntry[] = [[noun('God'), { Role: 'Patient' }]]

		expect(merge_base_and_complex_contexts({ base, complex, is_complex })).toEqual(base)
	})

	it('adds a complex concept that only occurs once the complex words are explicated', () => {
		const base: ContextArgumentEntry[] = [[noun('God'), { Role: 'Agent' }]]
		const complex: ContextArgumentEntry[] = [[noun('God'), { Role: 'Agent' }], [sabbath, { Role: 'Patient', 'Complex Handling': 'None' }]]

		expect(merge_base_and_complex_contexts({ base, complex, is_complex })).toEqual([
			...base,
			[sabbath, { Role: 'Patient', 'Complex Handling': 'Explication' }],
		])
	})

	it("compares only the complex word of a paired argument, since the complex version's arguments are target entities without pairings", () => {
		// the base version names the whole pairing, but the complex version only has the complex word left
		const base: [ConceptKey, ContextArguments][] = [[bless, { Patient: 'day-A/Sabbath-A', 'Complex Handling': 'None' }]]
		const complex: [ConceptKey, ContextArguments][] = [[bless, { Patient: 'Sabbath-A', 'Complex Handling': 'None' }]]

		expect(merge_base_and_complex_contexts({ base, complex, is_complex })).toEqual(base)
	})

	it('does not repeat a complex occurrence whose context matches the base one', () => {
		const base: ContextArgumentEntry[] = [[sabbath, { Role: 'Patient', 'Complex Handling': 'None' }]]
		const complex: ContextArgumentEntry[] = [[sabbath, { Role: 'Patient', 'Complex Handling': 'None' }]]

		expect(merge_base_and_complex_contexts({ base, complex, is_complex })).toEqual(base)
	})

	it('ignores the Pairing and Complex Handling values when comparing contexts', () => {
		const base: ContextArgumentEntry[] = [[sabbath, { Role: 'Patient', Pairing: 'day-A', 'Complex Handling': 'Pairing' }]]
		const complex: ContextArgumentEntry[] = [[sabbath, { Role: 'Patient', 'Complex Handling': 'None' }]]

		expect(merge_base_and_complex_contexts({ base, complex, is_complex })).toEqual(base)
	})

	it("drops a complex concept's changed context when it only differs because another concept was explicated", () => {
		// 'God blessed the seventh day' -> 'God blessed the Sabbath': bless's context now names Sabbath
		const base: ContextArgumentEntry[] = [
			[bless, { Patient: 'seventh-day-A', 'Complex Handling': 'None' }],
			[seventh_day, { Role: 'Patient', 'Complex Handling': 'None' }],
		]
		const complex: ContextArgumentEntry[] = [
			[bless, { Patient: 'Sabbath-A', 'Complex Handling': 'None' }],
			[sabbath, { Role: 'Patient', 'Complex Handling': 'None' }],
		]

		expect(merge_base_and_complex_contexts({ base, complex, is_complex })).toEqual([
			...base,
			[sabbath, { Role: 'Patient', 'Complex Handling': 'Explication' }],
		])
	})

	it('keeps every explicated context when a concept has a different number of unmatched ones in each version', () => {
		const base: ContextArgumentEntry[] = [[sabbath, { Role: 'Agent' }]]
		const complex: ContextArgumentEntry[] = [[sabbath, { Role: 'Patient' }], [sabbath, { Role: 'Source' }]]

		expect(merge_base_and_complex_contexts({ base, complex, is_complex })).toEqual([
			...base,
			[sabbath, { Role: 'Patient', 'Complex Handling': 'Explication' }],
			[sabbath, { Role: 'Source', 'Complex Handling': 'Explication' }],
		])
	})
})

// The table comes from the real Sources migration, so a mismatch between it and the SQL here fails the tests.
const EXHAUSTIVE_EXAMPLES_MIGRATION = new URL('../../../migrations/sources/0001_add_exhaustive_examples.sql', import.meta.url)

// D1 is the one true boundary: this stands in for a session over an in-memory SQLite database.
function create_sources() {
	const sqlite = new DatabaseSync(':memory:')
	// The migration also adds a column to Sources and records the new version
	sqlite.exec("CREATE TABLE Sources (id_primary TEXT); CREATE TABLE Version (version TEXT); INSERT INTO Version VALUES ('1.3.0')")
	sqlite.exec(readFileSync(EXHAUSTIVE_EXAMPLES_MIGRATION, 'utf-8'))

	type Statement = { sql: string, params: (string | number)[] }
	const db = {
		prepare: (sql: string) => ({
			bind: (...params: (string | number)[]) => ({ sql, params }),
		}),
		batch: async (statements: Statement[]) => {
			sqlite.exec('BEGIN')
			try {
				for (const { sql, params } of statements) sqlite.prepare(sql).run(...params)
				sqlite.exec('COMMIT')
			} catch (error) {
				sqlite.exec('ROLLBACK')
				throw error
			}
		},
	} as unknown as D1DatabaseSession

	return { sqlite, db }
}

describe('create_example_statements', () => {
	const genesis_1_1: Reference = { type: 'Bible', id_primary: 'Genesis', id_secondary: 1, id_tertiary: 1 }
	const genesis_1_2: Reference = { ...genesis_1_1, id_tertiary: 2 }

	// The statements are only a plan until a batch runs them, so every test goes through the stand-in's batch
	async function save_examples({ db, verses }: { db: D1DatabaseSession, verses: { reference: Reference, contexts: ContextArgumentEntry[] }[] }) {
		await db.batch(verses.flatMap(({ reference, contexts }) => create_example_statements({ db_source: db, reference, contexts })))
	}

	function insert_example({ sqlite, reference, concept, context }: { sqlite: DatabaseSync, reference: Reference, concept: ConceptKey, context: ContextArguments }) {
		sqlite.prepare('INSERT INTO Exhaustive_Examples VALUES (?, ?, ?, ?, ?, ?, ?)').run(
			concept.stem, concept.sense, concept.part_of_speech, primary_id_index(reference), reference.id_secondary, reference.id_tertiary, JSON.stringify(context),
		)
	}

	function examples_of({ sqlite, reference }: { sqlite: DatabaseSync, reference: Reference }) {
		return sqlite.prepare(`
			SELECT concept_stem, concept_sense, concept_part_of_speech, context_json FROM Exhaustive_Examples
			WHERE ref_id_primary = ? AND ref_id_secondary = ? AND ref_id_tertiary = ?
			ORDER BY concept_stem, context_json
		`).all(primary_id_index(reference), reference.id_secondary, reference.id_tertiary)
	}

	function sources_with_one_recorded_verse() {
		const sources = create_sources()
		insert_example({ sqlite: sources.sqlite, reference: genesis_1_1, concept: noun('God'), context: { Role: 'Agent' } })
		insert_example({ sqlite: sources.sqlite, reference: genesis_1_1, concept: verb('walk'), context: {} })
		insert_example({ sqlite: sources.sqlite, reference: genesis_1_2, concept: noun('God'), context: { Role: 'Patient' } })
		return sources
	}

	it("replaces the verse's examples with the new contexts", async () => {
		const { sqlite, db } = sources_with_one_recorded_verse()

		await save_examples({ db, verses: [{ reference: genesis_1_1, contexts: [[noun('God'), { Role: 'Source' }], [noun('sky'), {}]] }] })

		expect(examples_of({ sqlite, reference: genesis_1_1 })).toEqual([
			{ concept_stem: 'God', concept_sense: 'A', concept_part_of_speech: 'Noun', context_json: '{"Role":"Source"}' },
			{ concept_stem: 'sky', concept_sense: 'A', concept_part_of_speech: 'Noun', context_json: '{}' },
		])
	})

	it('records every context of a concept as its own example', async () => {
		const { sqlite, db } = create_sources()

		await save_examples({ db, verses: [{ reference: genesis_1_1, contexts: [[noun('sky'), {}], [noun('sky'), { Role: 'Agent' }]] }] })

		expect(examples_of({ sqlite, reference: genesis_1_1 })).toHaveLength(2)
	})

	it('replaces the examples of several verses in one batch', async () => {
		const { sqlite, db } = sources_with_one_recorded_verse()

		await save_examples({ db, verses: [
			{ reference: genesis_1_1, contexts: [[noun('sky'), {}]] },
			{ reference: genesis_1_2, contexts: [[verb('walk'), {}]] },
		] })

		expect(examples_of({ sqlite, reference: genesis_1_1 })).toHaveLength(1)
		expect(examples_of({ sqlite, reference: genesis_1_2 })).toEqual([
			{ concept_stem: 'walk', concept_sense: 'A', concept_part_of_speech: 'Verb', context_json: '{}' },
		])
	})

	it('clears the examples of a verse that no longer has any', async () => {
		const { sqlite, db } = sources_with_one_recorded_verse()

		await save_examples({ db, verses: [{ reference: genesis_1_1, contexts: [] }] })

		expect(examples_of({ sqlite, reference: genesis_1_1 })).toEqual([])
	})

	it("leaves the other verses' examples alone", async () => {
		const { sqlite, db } = sources_with_one_recorded_verse()

		await save_examples({ db, verses: [{ reference: genesis_1_1, contexts: [] }] })

		expect(examples_of({ sqlite, reference: genesis_1_2 })).toEqual([
			{ concept_stem: 'God', concept_sense: 'A', concept_part_of_speech: 'Noun', context_json: '{"Role":"Patient"}' },
		])
	})

	it('changes nothing for a primary id TBTA does not list', async () => {
		const { sqlite, db } = sources_with_one_recorded_verse()

		expect(() => create_example_statements({ db_source: db, reference: { ...genesis_1_1, id_primary: 'Not A Book' }, contexts: [[noun('sky'), {}]] }))
			.toThrow('has no id')

		expect(examples_of({ sqlite, reference: genesis_1_1 })).toHaveLength(2)
	})
})
