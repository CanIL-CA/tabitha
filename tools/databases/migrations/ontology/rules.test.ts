import { afterAll, describe, expect, it } from 'bun:test'
import Database from 'bun:sqlite'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { BUMP_PATCH_SQL, complex_rules_differ, is_newer_rules_version, read_delivered_rules, rules_import_problem, rules_import_sql, rules_version_label, type RulesState } from './rules'

// How TBTA stores rules version 1.04: a 4-byte float, read back as a double.
const STORED_1_04 = 1.0399999618530273

const COLUMNS = ['ID', 'GroupName', 'InputStructures', 'GrammarTopics']

const temp_dir = mkdtempSync(join(tmpdir(), 'tabitha-rules-test-'))
afterAll(() => rmSync(temp_dir, { recursive: true, force: true }))

function create_ontology({ db, rules_version, version }: {
	db: Database
	rules_version: number
	version: string
}) {
	db.run('CREATE TABLE Rules_ComplexConcepts (ID INTEGER PRIMARY KEY, GroupName TEXT, InputStructures TEXT, GrammarTopics TEXT)')
	db.run('CREATE TABLE Properties (ID INTEGER, MultiTexts TEXT, ComplexConceptInsertionRulesVersion REAL)')
	db.run('CREATE TABLE Version (version TEXT)')
	db.run('INSERT INTO Properties VALUES (1, ?, ?)', ['6^9^1|', rules_version])
	db.run('INSERT INTO Version VALUES (?)', [version])
}

function rules_state(overrides: Partial<RulesState>): RulesState {
	return { rules_version: STORED_1_04, columns: COLUMNS, row_count: 286, version: '4.3.0', ...overrides }
}

describe('read_delivered_rules', () => {
	it('reads the rules version, columns, row count and Ontology version from a delivered file', () => {
		const ontology_path = join(temp_dir, 'Ontology.sqlite')
		const db = new Database(ontology_path)
		create_ontology({ db, rules_version: STORED_1_04, version: '3.0.9533' })
		db.run(`INSERT INTO Rules_ComplexConcepts VALUES (1, 'Complex Object Insertion Rules - Group 1', 'a', '2Areconcile'), (2, 'Complex Object Insertion Rules - Group 1', 'b', '2Aadultery')`)
		db.close()

		expect(read_delivered_rules({ ontology_path })).toEqual({
			rules_version: STORED_1_04,
			columns: COLUMNS,
			row_count: 2,
			version: '3.0.9533',
		})
	})
})

describe('is_newer_rules_version', () => {
	it('is true for a higher version', () => {
		expect(is_newer_rules_version({ delivered: 1.05, live: STORED_1_04 })).toBe(true)
	})

	it("is false for the same version, even when one side carries the float's rounding error", () => {
		expect(is_newer_rules_version({ delivered: STORED_1_04, live: 1.04 })).toBe(false)
		expect(is_newer_rules_version({ delivered: 1.04, live: STORED_1_04 })).toBe(false)
	})

	it('is false for an older version', () => {
		expect(is_newer_rules_version({ delivered: 1.03, live: STORED_1_04 })).toBe(false)
	})
})

describe('rules_version_label', () => {
	it('shows the version as TBTA users know it', () => {
		expect(rules_version_label(STORED_1_04)).toBe('1.04')
		expect(rules_version_label(1)).toBe('1')
	})
})

describe('rules_import_problem', () => {
	it('accepts newer rules with the same columns, in any order', () => {
		const delivered = rules_state({ rules_version: 1.05, columns: [...COLUMNS].reverse() })

		expect(rules_import_problem({ delivered, live: rules_state({}) })).toBeNull()
	})

	it('refuses a delivery without rules', () => {
		const delivered = rules_state({ rules_version: 1.05, row_count: 0 })

		expect(rules_import_problem({ delivered, live: rules_state({}) })).toMatch(/no rows/)
	})

	it('refuses different columns, naming the missing and extra ones', () => {
		const delivered = rules_state({ rules_version: 1.05, columns: ['ID', 'GroupName', 'InputStructures', 'Audience'] })

		const problem = rules_import_problem({ delivered, live: rules_state({}) })

		expect(problem).toContain('missing: GrammarTopics')
		expect(problem).toContain('extra: Audience')
	})

	it('refuses rules that are not newer, naming both versions', () => {
		const problem = rules_import_problem({ delivered: rules_state({}), live: rules_state({}) })

		expect(problem).toMatch(/1\.04.*1\.04/)
	})
})

describe('rules_import_sql', () => {
	const NEW_RULES = [
		`INSERT INTO Rules_ComplexConcepts(ID,GroupName,InputStructures,GrammarTopics) VALUES(1,'Complex Object Insertion Rules - Group 1','{~|c-`,
		`(~|n-,,,,','2Areconcile');`,
		`INSERT INTO Rules_ComplexConcepts(ID,GroupName,InputStructures,GrammarTopics) VALUES(3,'Complex Event Insertion Rules','it''s new','2Bforgive');`,
	].join('\r\n')

	function import_into({ version }: { version: string }): Database {
		const db = new Database(':memory:')
		create_ontology({ db, rules_version: STORED_1_04, version })
		db.run(`INSERT INTO Rules_ComplexConcepts VALUES (1, 'old', 'old', '2Aold'), (2, 'gone', 'gone', '2Agone')`)
		db.run(rules_import_sql({ inserts: NEW_RULES, rules_version: 1.05 }))
		return db
	}

	it('replaces every rule with the delivered ones, keeping their line endings', () => {
		const db = import_into({ version: '4.3.0' })

		expect(db.query('SELECT ID, InputStructures, GrammarTopics FROM Rules_ComplexConcepts ORDER BY ID').all()).toEqual([
			{ ID: 1, InputStructures: '{~|c-\r\n(~|n-,,,,', GrammarTopics: '2Areconcile' },
			{ ID: 3, InputStructures: "it's new", GrammarTopics: '2Bforgive' },
		])
	})

	it('sets the rules version and leaves the rest of Properties alone', () => {
		const db = import_into({ version: '4.3.0' })

		expect(db.query('SELECT MultiTexts, ComplexConceptInsertionRulesVersion FROM Properties').get()).toEqual({ MultiTexts: '6^9^1|', ComplexConceptInsertionRulesVersion: 1.05 })
	})

	it('bumps only the patch of the Ontology version', () => {
		const db = import_into({ version: '4.3.0' })

		expect(db.query('SELECT version FROM Version').get()).toEqual({ version: '4.3.1' })
	})
})

describe('BUMP_PATCH_SQL', () => {
	it.each([
		['4.1.0', '4.1.1'],
		['3.0.9533', '3.0.9534'],
		['10.12.99', '10.12.100'],
	])('bumps %s to %s', (version, bumped) => {
		const db = new Database(':memory:')
		db.run('CREATE TABLE Version (version TEXT)')
		db.run('INSERT INTO Version VALUES (?)', [version])

		db.run(BUMP_PATCH_SQL)

		expect(db.query('SELECT version FROM Version').get()).toEqual({ version: bumped })
	})
})

describe('complex_rules_differ', () => {
	type Rule = { id: number, input_structures: string, references: string }

	const SHEOL: Rule = { id: 1, input_structures: '[N:Sheol]', references: 'Psa 16:10' }
	const MOAT: Rule = { id: 2, input_structures: '[N:moat]', references: 'Dan 9:25' }

	function write_language({ name, rules }: { name: string, rules: Rule[] }): string {
		const path = join(temp_dir, `${name}.sqlite`)
		const db = new Database(path, { create: true })
		db.run('CREATE TABLE Rules_ComplexConcepts (ID INTEGER PRIMARY KEY, GroupName TEXT, InputStructures TEXT, "References" TEXT)')
		for (const rule of rules) {
			db.run('INSERT INTO Rules_ComplexConcepts VALUES (?, ?, ?, ?)', [rule.id, 'Complex Object Insertion Rules', rule.input_structures, rule.references])
		}
		db.close(true)
		return path
	}

	it('ignores IDs, References and row order, which TBTA rewrites', () => {
		const previous_language_path = write_language({ name: 'English_previous_same', rules: [SHEOL, MOAT] })
		const language_path = write_language({ name: 'English_same', rules: [{ ...MOAT, id: 7, references: '' }, { ...SHEOL, id: 9, references: 'Luk 16:23' }] })

		expect(complex_rules_differ({ language_path, previous_language_path })).toBe(false)
	})

	it('sees a changed rule', () => {
		const previous_language_path = write_language({ name: 'English_previous_changed', rules: [SHEOL, MOAT] })
		const language_path = write_language({ name: 'English_changed', rules: [SHEOL, { ...MOAT, input_structures: '[N:moat][Adj:long]' }] })

		expect(complex_rules_differ({ language_path, previous_language_path })).toBe(true)
	})

	it('sees an added rule', () => {
		const previous_language_path = write_language({ name: 'English_previous_added', rules: [SHEOL] })
		const language_path = write_language({ name: 'English_added', rules: [SHEOL, MOAT] })

		expect(complex_rules_differ({ language_path, previous_language_path })).toBe(true)
	})
})
