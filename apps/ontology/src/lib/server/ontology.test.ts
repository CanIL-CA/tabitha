import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { get_concepts, get_public_simplification_hints, merge_how_to_results } from './ontology'
import type { Concept, HowToHint } from '#lib/types.js'
import { LEVEL_NOT_IN_ONTOLOGY } from '@tabitha/domain/ontology'

function concept({ stem = 'baby', sense = 'A', part_of_speech = 'Noun' as Concept['part_of_speech'] } = {}): Concept {
	return {
		id: `${stem}-${sense}-${part_of_speech}`,
		stem,
		sense,
		part_of_speech,
		level: 1,
		categorization: '',
		examples: '',
		gloss: 'a very young child',
		brief_gloss: '',
		occurrences: 3,
		categories: [],
		curated_examples: [],
		curated_examples_raw: '',
		status: 'in ontology',
		how_to_hints: [],
		pending_changes: [],
	}
}

function hint({ stem = 'baby', sense = 'A', part_of_speech = 'Noun' }: Partial<HowToHint> = {}): HowToHint {
	return {
		id: 1,
		stem,
		sense,
		part_of_speech,
		structure: 'structure',
		pairing: 'pairing',
		explication: 'explication',
		notes: '',
	}
}

describe('merge_how_to_results', () => {
	it('returns the concepts unchanged when there are no how-to results', () => {
		const concepts = [concept()]

		expect(merge_how_to_results({ concepts, how_to_results: [] })).toEqual(concepts)
	})

	it('attaches a how-to hint to the concept with the same stem, sense and part of speech', () => {
		const matching = hint()

		const [merged] = merge_how_to_results({ concepts: [concept()], how_to_results: [matching] })

		expect(merged.how_to_hints).toEqual([matching])
	})

	it('attaches several hints for one concept in order', () => {
		const first = hint()
		const second = { ...hint(), explication: 'another' }

		const [merged] = merge_how_to_results({ concepts: [concept()], how_to_results: [first, second] })

		expect(merged.how_to_hints).toEqual([first, second])
	})

	it('does not attach a hint that differs in sense or part of speech', () => {
		const merged = merge_how_to_results({
			concepts: [concept()],
			how_to_results: [hint({ sense: 'B' }), hint({ part_of_speech: 'Verb' })],
		})

		expect(merged[0].how_to_hints).toEqual([])
		expect(merged).toHaveLength(3)
	})

	it('adds a "not in the Ontology" placeholder concept for a hint that matches none', () => {
		const orphan = hint({ stem: 'swaddle', sense: 'A', part_of_speech: 'Verb' })

		const merged = merge_how_to_results({ concepts: [concept()], how_to_results: [orphan] })

		expect(merged).toHaveLength(2)
		expect(merged[1]).toMatchObject({
			id: 'swaddle-A-Verb',
			stem: 'swaddle',
			sense: 'A',
			part_of_speech: 'Verb',
			level: LEVEL_NOT_IN_ONTOLOGY,
			status: 'not used',
			gloss: 'NOT IN THE ONTOLOGY, but suggestions are available',
			occurrences: 0,
			categories: [],
			pending_changes: [],
			how_to_hints: [orphan],
		})
	})

	it('groups several hints for the same missing concept under one placeholder', () => {
		const orphan = hint({ stem: 'swaddle', part_of_speech: 'Verb' })
		const another = { ...orphan, explication: 'another' }

		const merged = merge_how_to_results({ concepts: [], how_to_results: [orphan, another] })

		expect(merged).toHaveLength(1)
		expect(merged[0].how_to_hints).toEqual([orphan, another])
	})
})

// The columns search reads, as they're defined in the Ontology snapshots (tools/databases/snapshots), with stems from the Ontology
const SEARCH_SCHEMA = `
	CREATE TABLE Concepts (id INTEGER, stem TEXT, sense TEXT, part_of_speech TEXT, level INTEGER, gloss TEXT, categorization TEXT, curated_examples TEXT);
	CREATE TABLE Complex_Terms (id INTEGER, stem TEXT, sense TEXT, part_of_speech TEXT, structure TEXT, pairing TEXT, explication TEXT, notes TEXT);
	CREATE TABLE Changes (id INTEGER, concept_stem TEXT, concept_sense TEXT, concept_part_of_speech TEXT, action TEXT, data TEXT, version TEXT, status TEXT);
	CREATE TABLE Change_Events (id INTEGER PRIMARY KEY, change_id INTEGER, event TEXT, user_id INTEGER, date TEXT, note TEXT);
	INSERT INTO Concepts VALUES (1, '-Begin Episode', 'A', 'Adposition', 1, 'marks the beginning of a new episode', '', '');
	INSERT INTO Concepts VALUES (2, 'Day-of-Atonement', 'A', 'Noun', 4, 'the day Israel''s sins were forgiven', '', '');
	INSERT INTO Concepts VALUES (3, 'atonement', 'A', 'Noun', 3, 'the removal of sin', '', '');
	INSERT INTO Concepts VALUES (4, 'take-off', 'A', 'Verb', 2, 'to remove clothing', '', '');
	INSERT INTO Concepts VALUES (5, 'off', 'A', 'Adverb', 1, 'away from', '', '');
	INSERT INTO Concepts VALUES (6, 'offer', 'A', 'Verb', 2, 'to give as a sacrifice', '', '');
	INSERT INTO Concepts VALUES (7, 'tree', 'A', 'Noun', 1, 'a large plant', '', '');
	INSERT INTO Concepts VALUES (8, 'tree-fig', 'A', 'Noun', 2, 'a tree that grows figs', '', '');
	INSERT INTO Concepts VALUES (9, 'bend-over', 'A', 'Verb', 2, 'to lower the upper body', '', '');
	INSERT INTO Complex_Terms VALUES (1, 'bend-over', 'A', 'Verb', 'structure', 'pairing', 'explication', '');
	INSERT INTO Complex_Terms VALUES (2, 'broom-tree-or-bush', '', 'Noun', 'structure', 'pairing', 'explication', '');
`

// Wraps an in-memory SQLite database in the slice of D1's session API that search uses
function create_search_db(): D1DatabaseSession {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec(SEARCH_SCHEMA)

	const statement = ({ sql, params }: { sql: string, params: SQLInputValue[] }) => ({
		all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
	})

	return {
		prepare: (sql: string) => ({ ...statement({ sql, params: [] }), bind: (...params: SQLInputValue[]) => statement({ sql, params }) }),
	} as unknown as D1DatabaseSession
}

async function search(q: string): Promise<Concept[]> {
	return get_concepts(create_search_db())({ q, scope: 'stems', category: '' })
}

const stems_of = (concepts: Concept[]) => concepts.map(concept => concept.stem)

describe('get_concepts', () => {
	it('finds whole words inside hyphenated terms, but not parts of words', async () => {
		const stems = stems_of(await search('off'))

		expect(stems.sort()).toEqual(['off', 'take-off'])
	})

	it('lists exact matches first', async () => {
		const stems = stems_of(await search('atonement'))

		expect(stems).toEqual(['atonement', 'Day-of-Atonement'])
	})

	it('finds how-to terms by a word inside them', async () => {
		const stems = stems_of(await search('tree'))

		expect(stems.sort()).toEqual(['broom-tree-or-bush', 'tree', 'tree-fig'])
	})

	it("keeps a how-to term with its concept when a word inside it matches, so it isn't labeled as missing from the Ontology", async () => {
		const [bend_over] = await search('over')

		expect(bend_over.stem).toBe('bend-over')
		expect(bend_over.status).toBe('in ontology')
		expect(bend_over.how_to_hints).toHaveLength(1)
	})

	it('matches the whole stem when the search has wildcards', async () => {
		const stems = stems_of(await search('tree*'))

		expect(stems.sort()).toEqual(['tree', 'tree-fig'])
	})

	it('finds nothing for an empty search, even stems that start with a hyphen', async () => {
		expect(await search('')).toEqual([])
	})
})

describe('get_public_simplification_hints', () => {
	it('matches whole stems only, so API lookups are unchanged', async () => {
		const hints = await get_public_simplification_hints(create_search_db())({ q: 'over', scope: 'stems', category: '' })

		expect(hints).toEqual([])
	})
})
