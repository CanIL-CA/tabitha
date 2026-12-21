import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { trim_examples } from '../ontology/fixture'
import { fixture_filename } from './fixture'

// As a D1 export writes a Sources database: multi-line CREATE statements, one INSERT per line
const SOURCES_EXPORT = [
	'PRAGMA defer_foreign_keys=TRUE;',
	`CREATE TABLE Exhaustive_Examples (
	concept_stem TEXT NOT NULL,
	concept_sense TEXT NOT NULL,
	concept_part_of_speech TEXT NOT NULL,
	ref_id_primary INTEGER NOT NULL,
	ref_id_secondary INTEGER NOT NULL,
	ref_id_tertiary INTEGER NOT NULL,
	context_json TEXT NOT NULL
) STRICT;`,
	'CREATE INDEX idx_exhaustive_examples_concept ON Exhaustive_Examples (concept_stem, concept_sense, concept_part_of_speech);',
]

function example({ stem, book, verse }: { stem: string, book: number, verse: number }): string {
	const columns = '"concept_stem","concept_sense","concept_part_of_speech","ref_id_primary","ref_id_secondary","ref_id_tertiary","context_json"'
	return `INSERT INTO "Exhaustive_Examples" (${columns}) VALUES('${stem}','A','Noun',${book},1,${verse},'{}');`
}

describe('a Sources export trimmed by concept', () => {
	test('keeps the first examples of each concept across every book', () => {
		const sql = [
			...SOURCES_EXPORT,
			example({ stem: 'love', book: 1, verse: 1 }),
			example({ stem: 'love', book: 1, verse: 2 }),
			example({ stem: 'love', book: 40, verse: 1 }),
			example({ stem: 'kill', book: 13, verse: 1 }),
			'',
		].join('\n')

		const db = new Database(':memory:')
		db.run(trim_examples({ sql, key_columns: 3, per_key: 2 }))

		expect(db.query('SELECT concept_stem, ref_id_primary, ref_id_tertiary FROM Exhaustive_Examples ORDER BY rowid').all()).toEqual([
			{ concept_stem: 'love', ref_id_primary: 1, ref_id_tertiary: 1 },
			{ concept_stem: 'love', ref_id_primary: 1, ref_id_tertiary: 2 },
			{ concept_stem: 'kill', ref_id_primary: 13, ref_id_tertiary: 1 },
		])
	})
})

describe('fixture_filename', () => {
	test("names the fixture after the text and its version, in the backup's spelling", () => {
		expect(fixture_filename({ text: 'GrammarIntroduction', version: '1.4.1' })).toBe('Sources_GrammarIntroduction_1-4-1_fixture.tabitha.sqlite.sql')
	})
})
