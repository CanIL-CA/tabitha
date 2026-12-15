import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { primary_id_index } from '@tabitha/domain/source'
import type { ConceptKey, ContextArguments, Reference } from '@tabitha/types'
import type { ContextArgumentEntry } from './example_context'
import { calculate_occurrence_changes, merge_base_and_complex_contexts, save_examples } from './record_occurrences'

function noun(stem: string): ConceptKey {
	return { stem, sense: 'A', part_of_speech: 'Noun' }
}

function verb(stem: string): ConceptKey {
	return { stem, sense: 'A', part_of_speech: 'Verb' }
}

function count({ concept, occurrences }: { concept: ConceptKey, occurrences: number }) {
	return { ...concept, occurrences }
}

describe('calculate_occurrence_changes', () => {
	it('adds one for each new context of a concept that had no examples', () => {
		const changes = calculate_occurrence_changes({
			previous: [],
			contexts: [[noun('God'), {}], [noun('God'), { Role: 'Agent' }], [verb('walk'), {}]],
		})

		expect(changes).toEqual([count({ concept: noun('God'), occurrences: 2 }), count({ concept: verb('walk'), occurrences: 1 })])
	})

	it('subtracts the previous examples of a concept that no longer occurs', () => {
		const changes = calculate_occurrence_changes({ previous: [count({ concept: noun('God'), occurrences: 3 })], contexts: [] })

		expect(changes).toEqual([count({ concept: noun('God'), occurrences: -3 })])
	})

	it('reports only the difference for a concept that still occurs', () => {
		const changes = calculate_occurrence_changes({ previous: [count({ concept: noun('God'), occurrences: 3 })], contexts: [[noun('God'), {}]] })

		expect(changes).toEqual([count({ concept: noun('God'), occurrences: -2 })])
	})

	it('leaves out a concept whose count is unchanged', () => {
		const changes = calculate_occurrence_changes({ previous: [count({ concept: noun('God'), occurrences: 1 })], contexts: [[noun('God'), { Role: 'Agent' }]] })

		expect(changes).toEqual([])
	})

	it('keeps concepts with the same stem and sense but a different part of speech apart', () => {
		const changes = calculate_occurrence_changes({ previous: [], contexts: [[noun('walk'), {}], [verb('walk'), {}]] })

		expect(changes).toEqual([count({ concept: noun('walk'), occurrences: 1 }), count({ concept: verb('walk'), occurrences: 1 })])
	})
})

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

// D1 is the one true boundary: this stands in for a session over an in-memory SQLite database.
function create_ontology() {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec(`
		CREATE TABLE Concepts (stem TEXT, sense TEXT, part_of_speech TEXT, occurrences INTEGER, level INTEGER);
		CREATE TABLE Exhaustive_Examples (concept_stem TEXT, concept_sense TEXT, concept_part_of_speech TEXT, ref_type TEXT, ref_id_primary INTEGER, ref_id_secondary INTEGER, ref_id_tertiary INTEGER, context_json TEXT);
	`)

	type Statement = { sql: string, params: (string | number)[] }
	const db = {
		prepare: (sql: string) => ({
			all: async () => ({ results: sqlite.prepare(sql).all() }),
			bind: (...params: (string | number)[]) => ({
				sql,
				params,
				all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
			}),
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

describe('save_examples', () => {
	const genesis_1_1: Reference = { type: 'Bible', id_primary: 'Genesis', id_secondary: 1, id_tertiary: 1 }
	const genesis_1_2: Reference = { ...genesis_1_1, id_tertiary: 2 }

	function insert_example({ sqlite, reference, concept, context }: { sqlite: DatabaseSync, reference: Reference, concept: ConceptKey, context: ContextArguments }) {
		sqlite.prepare('INSERT INTO Exhaustive_Examples VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
			concept.stem, concept.sense, concept.part_of_speech, reference.type, primary_id_index(reference), reference.id_secondary, reference.id_tertiary, JSON.stringify(context),
		)
	}

	function examples_of({ sqlite, reference }: { sqlite: DatabaseSync, reference: Reference }) {
		return sqlite.prepare(`
			SELECT concept_stem, context_json FROM Exhaustive_Examples
			WHERE ref_type = ? AND ref_id_primary = ? AND ref_id_secondary = ? AND ref_id_tertiary = ?
			ORDER BY concept_stem, context_json
		`).all(reference.type, primary_id_index(reference), reference.id_secondary, reference.id_tertiary)
	}

	function occurrences_by_stem(sqlite: DatabaseSync) {
		const rows = sqlite.prepare('SELECT stem, occurrences FROM Concepts ORDER BY stem').all() as { stem: string, occurrences: number }[]
		return Object.fromEntries(rows.map(({ stem, occurrences }) => [stem, occurrences]))
	}

	function ontology_with_one_recorded_verse() {
		const ontology = create_ontology()
		ontology.sqlite.exec(`INSERT INTO Concepts VALUES ('God', 'A', 'Noun', 2, 1), ('walk', 'A', 'Verb', 1, 1), ('sky', 'A', 'Noun', 0, 1)`)
		insert_example({ sqlite: ontology.sqlite, reference: genesis_1_1, concept: noun('God'), context: { Role: 'Agent' } })
		insert_example({ sqlite: ontology.sqlite, reference: genesis_1_1, concept: verb('walk'), context: {} })
		insert_example({ sqlite: ontology.sqlite, reference: genesis_1_2, concept: noun('God'), context: { Role: 'Patient' } })
		return ontology
	}

	it("replaces the verse's examples with the new contexts", async () => {
		const { sqlite, db } = ontology_with_one_recorded_verse()

		await save_examples({ db_ontology: db, reference: genesis_1_1, contexts: [[noun('God'), { Role: 'Source' }], [noun('sky'), {}]] })

		expect(examples_of({ sqlite, reference: genesis_1_1 })).toEqual([
			{ concept_stem: 'God', context_json: '{"Role":"Source"}' },
			{ concept_stem: 'sky', context_json: '{}' },
		])
	})

	it("adjusts each concept's occurrences by the difference", async () => {
		const { sqlite, db } = ontology_with_one_recorded_verse()

		await save_examples({ db_ontology: db, reference: genesis_1_1, contexts: [[noun('God'), { Role: 'Source' }], [noun('sky'), {}], [noun('sky'), { Role: 'Agent' }]] })

		expect(occurrences_by_stem(sqlite)).toEqual({ God: 2, sky: 2, walk: 0 })
	})

	it("leaves the other verses' examples alone", async () => {
		const { sqlite, db } = ontology_with_one_recorded_verse()

		await save_examples({ db_ontology: db, reference: genesis_1_1, contexts: [] })

		expect(examples_of({ sqlite, reference: genesis_1_2 })).toEqual([{ concept_stem: 'God', context_json: '{"Role":"Patient"}' }])
	})

	it('changes nothing for a primary id TBTA does not list', async () => {
		const { sqlite, db } = ontology_with_one_recorded_verse()

		await expect(save_examples({ db_ontology: db, reference: { ...genesis_1_1, id_primary: 'Not A Book' }, contexts: [[noun('sky'), {}]] }))
			.rejects.toThrow('has no id')

		expect(examples_of({ sqlite, reference: genesis_1_1 })).toHaveLength(2)
		expect(occurrences_by_stem(sqlite)).toEqual({ God: 2, sky: 0, walk: 1 })
	})
})
