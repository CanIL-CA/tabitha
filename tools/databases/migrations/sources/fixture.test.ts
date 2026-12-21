import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { trim_examples } from '../ontology/fixture'
import { fill_examples_from_ontology, fixture_filename } from './fixture'

// As a D1 export writes a Sources database: multi-line CREATE statements, one INSERT per line
const SOURCES_EXPORT = [
	'PRAGMA defer_foreign_keys=TRUE;',
	`CREATE TABLE Sources (
		type TEXT NOT NULL,
		id_primary TEXT NOT NULL,
		id_secondary INTEGER NOT NULL,
		id_tertiary INTEGER NOT NULL,
		examples_rules_version REAL
	) STRICT
;`,
	`INSERT INTO "Sources" ("type","id_primary","id_secondary","id_tertiary","examples_rules_version") VALUES('Bible','Genesis',1,1,NULL);`,
	`INSERT INTO "Sources" ("type","id_primary","id_secondary","id_tertiary","examples_rules_version") VALUES('Bible','Genesis',1,2,NULL);`,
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
	'',
].join('\n')

const RULES_VERSION = '1.0399999618530273'

function ontology_example({ stem, source = 'Bible', book = 1, verse = 1, context = `'{}'` }: {
	stem: string
	source?: string
	book?: number
	verse?: number
	context?: string
}): string {
	const columns = '"concept_stem","concept_sense","concept_part_of_speech","ref_type","ref_id_primary","ref_id_secondary","ref_id_tertiary","context_json"'
	return `INSERT INTO "Exhaustive_Examples" (${columns}) VALUES('${stem}','A','Noun','${source}',${book},1,${verse},${context});`
}

function ontology_export(examples: string[]): string {
	return [
		'CREATE TABLE Properties (ID INTEGER, MultiTexts TEXT, ComplexConceptInsertionRulesVersion REAL);',
		`INSERT INTO "Properties" ("ID","MultiTexts","ComplexConceptInsertionRulesVersion") VALUES(1,'6^9^1|4^17^1|',${RULES_VERSION});`,
		...examples,
	].join('\n')
}

function load(sql: string): Database {
	const db = new Database(':memory:')
	db.run(sql)
	return db
}

describe('fill_examples_from_ontology', () => {
	test("adds only the text's own examples, without ref_type, to a database that loads", () => {
		const ontology_sql = ontology_export([
			ontology_example({ stem: 'love', book: 1 }),
			ontology_example({ stem: 'love', source: 'GrammarIntroduction', book: 3 }),
			ontology_example({ stem: 'kill', book: 13 }),
		])

		const db = load(fill_examples_from_ontology({ sql: SOURCES_EXPORT, ontology_sql, text: 'Bible' }))

		expect(db.query('SELECT concept_stem, ref_id_primary FROM Exhaustive_Examples ORDER BY rowid').all()).toEqual([
			{ concept_stem: 'love', ref_id_primary: 1 },
			{ concept_stem: 'kill', ref_id_primary: 13 },
		])
	})

	test("keeps each example's text exactly, including escaped quotes and newlines", () => {
		const ontology_sql = ontology_export([
			ontology_example({ stem: "o''clock", context: `replace('{"Note":"It''s\\nhere"}','\\n',char(10))` }),
		])

		const db = load(fill_examples_from_ontology({ sql: SOURCES_EXPORT, ontology_sql, text: 'Bible' }))

		expect(db.query('SELECT concept_stem, context_json FROM Exhaustive_Examples').all()).toEqual([
			{ concept_stem: "o'clock", context_json: `{"Note":"It's\nhere"}` },
		])
	})

	test("marks every verse with the Ontology's exact rules version", () => {
		const ontology_sql = ontology_export([ontology_example({ stem: 'love' })])

		const db = load(fill_examples_from_ontology({ sql: SOURCES_EXPORT, ontology_sql, text: 'Bible' }))

		expect(db.query('SELECT DISTINCT examples_rules_version FROM Sources').all()).toEqual([{ examples_rules_version: Number(RULES_VERSION) }])
	})

	test('stops when the Ontology has no examples for the text', () => {
		const ontology_sql = ontology_export([ontology_example({ stem: 'love', source: 'GrammarIntroduction' })])

		expect(() => fill_examples_from_ontology({ sql: SOURCES_EXPORT, ontology_sql, text: 'Bible' })).toThrow('no examples for Bible')
	})

	test('stops on an example row it cannot read instead of dropping it silently', () => {
		const ontology_sql = ontology_export([`INSERT INTO "Exhaustive_Examples" ("concept_stem") VALUES('love');`])

		expect(() => fill_examples_from_ontology({ sql: SOURCES_EXPORT, ontology_sql, text: 'Bible' })).toThrow('Unrecognized Ontology Exhaustive_Examples row')
	})

	test("stops when it can't read the rules version", () => {
		const ontology_sql = [
			`INSERT INTO "Properties" ("ID","ComplexConceptInsertionRulesVersion","MultiTexts") VALUES(1,${RULES_VERSION},'');`,
			ontology_example({ stem: 'love' }),
		].join('\n')

		expect(() => fill_examples_from_ontology({ sql: SOURCES_EXPORT, ontology_sql, text: 'Bible' })).toThrow('ComplexConceptInsertionRulesVersion')
	})

	// A current `sqlite3 .dump` writes unistr() for control characters, and CI's older sqlite3 can't load it
	test('writes no unistr()', () => {
		const ontology_sql = ontology_export([ontology_example({ stem: 'love', context: `'{"a":"b'||char(9)||'c"}'` })])

		expect(fill_examples_from_ontology({ sql: SOURCES_EXPORT, ontology_sql, text: 'Bible' })).not.toContain('unistr(')
	})
})

describe('a filled export trimmed by concept', () => {
	test('keeps the first examples of each concept across every book', () => {
		const ontology_sql = ontology_export([
			ontology_example({ stem: 'love', book: 1, verse: 1 }),
			ontology_example({ stem: 'love', book: 1, verse: 2 }),
			ontology_example({ stem: 'love', book: 40, verse: 1 }),
			ontology_example({ stem: 'kill', book: 13, verse: 1 }),
		])
		const filled = fill_examples_from_ontology({ sql: SOURCES_EXPORT, ontology_sql, text: 'Bible' })

		const db = load(trim_examples({ sql: filled, key_columns: 3, per_key: 2 }))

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
