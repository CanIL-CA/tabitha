import Database from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { load_examples } from './load'

// Grammar Introduction, Noun Phrases 1:1
const JOHN_WALKED = '~\\wd ~\\tg c-IDp00NNNNNNPNNNNNN.............~\\lu {~\\wd ~\\tg n-SAN.N........~\\lu (~\\wd ~\\tg N-1A1SDAnK3NN........~\\lu John~\\wd ~\\tg ~\\lu )~\\wd ~\\tg v-S.....~\\lu (~\\wd ~\\tg V-1ArUINAN...........~\\lu walk~\\wd ~\\tg ~\\lu )~\\wd ~\\tg .-~\\lu .~\\wd ~\\tg ~\\lu }~|AJohn|||||||||||||||||||||||||||||||||||'

function empty_ontology(): Database {
	const db = new Database(':memory:')
	db.run('CREATE TABLE Concepts (stem TEXT, sense TEXT, part_of_speech TEXT, occurrences INTEGER, level INTEGER)')
	db.run('CREATE TABLE Exhaustive_Examples (concept_stem TEXT, concept_sense TEXT, concept_part_of_speech TEXT, ref_type TEXT, ref_id_primary INTEGER, ref_id_secondary INTEGER, ref_id_tertiary INTEGER, context_json TEXT)')
	db.run(`INSERT INTO Concepts VALUES ('John', 'A', 'Noun', 0, 1), ('walk', 'A', 'Verb', 0, 1)`)
	return db
}

function sources_with({ rows }: { rows: [type: string, id_primary: string, semantic_encoding: string][] }): Database {
	const db = new Database(':memory:')
	db.run('CREATE TABLE Sources (type TEXT NOT NULL, id_primary TEXT NOT NULL, id_secondary INTEGER NOT NULL, id_tertiary INTEGER NOT NULL, semantic_encoding TEXT NOT NULL)')
	for (const [type, id_primary, semantic_encoding] of rows) db.run('INSERT INTO Sources VALUES (?, ?, 1, 1, ?)', [type, id_primary, semantic_encoding])
	return db
}

describe('load_examples', () => {
	it('records a Grammar Introduction example under its TBTA section id', async () => {
		const db_ontology = empty_ontology()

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
	})

	it('counts examples from every source text in occurrences', async () => {
		const db_ontology = empty_ontology()

		await load_examples({
			db_ontology,
			db_sources: [
				sources_with({ rows: [['Bible', 'Genesis', JOHN_WALKED]] }),
				sources_with({ rows: [['GrammarIntroduction', 'Noun Phrases', JOHN_WALKED]] }),
			],
			db_sources_complex: sources_with({ rows: [] }),
		})

		expect(db_ontology.query('SELECT occurrences FROM Concepts WHERE stem = ?').get('John')).toEqual({ occurrences: 2 })
	})

	it('skips a primary TBTA does not list rather than guessing an id', async () => {
		const db_ontology = empty_ontology()

		await load_examples({
			db_ontology,
			db_sources: [sources_with({ rows: [['GrammarIntroduction', 'NounPhrases', JOHN_WALKED]] })],
			db_sources_complex: sources_with({ rows: [] }),
		})

		expect(db_ontology.query('SELECT COUNT(*) AS count FROM Exhaustive_Examples').get()).toEqual({ count: 0 })
	})
})
