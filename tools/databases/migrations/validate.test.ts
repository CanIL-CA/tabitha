import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import Database from 'bun:sqlite'
import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { check_not_null_columns, validate_migration_output } from './validate'

describe('validate_migration_output', () => {
	let original_cwd: string
	let temp_dir: string

	beforeEach(() => {
		original_cwd = process.cwd()
		temp_dir = mkdtempSync(join(tmpdir(), 'tabitha-validate-test-'))
		mkdirSync(join(temp_dir, 'raw'))
		mkdirSync(join(temp_dir, 'snapshots'))
		process.chdir(temp_dir)
	})

	afterEach(() => {
		process.chdir(original_cwd)
		rmSync(temp_dir, { recursive: true, force: true })
	})

	function make_sources_db(rows: string[]): string {
		const path = join(temp_dir, 'raw', 'Sources_GrammarIntroduction_2026-11-30.tabitha.sqlite')
		const db = new Database(path)
		db.run('CREATE TABLE Sources (type, id_primary, id_secondary, id_tertiary)')
		for (const row of rows) db.run(`INSERT INTO Sources VALUES ('GrammarIntroduction', ?, '1', '1')`, [row])
		db.close(true)
		return path
	}

	const config = { row_count_table: 'Sources' }

	test('fails a table that came out empty, even with no prior snapshot to compare against', async () => {
		const db_path = make_sources_db([])

		await expect(validate_migration_output({ key: 'Sources_GrammarIntroduction', db_path, date: '2026-11-30', config })).rejects.toThrow(/failed validation/)
	})

	test('passes a table with rows and no prior snapshot', async () => {
		const db_path = make_sources_db(['Nouns'])

		await expect(validate_migration_output({ key: 'Sources_GrammarIntroduction', db_path, date: '2026-11-30', config })).resolves.toBeUndefined()
	})
})

describe('check_not_null_columns', () => {
	test('reports each column holding NULLs, and nothing for clean columns', () => {
		const db = new Database(':memory:')
		db.run('CREATE TABLE Concepts (stem TEXT, brief_gloss TEXT, categorization TEXT)')
		db.run("INSERT INTO Concepts VALUES ('bring', NULL, NULL), ('aunt', NULL, ''), ('abandon', 'leave', 'AB')")

		const failures = check_not_null_columns({ db, table: 'Concepts', columns: ['stem', 'brief_gloss', 'categorization'] })

		expect(failures).toEqual([
			'Concepts.brief_gloss has 2 NULL row(s)',
			'Concepts.categorization has 1 NULL row(s)',
		])
		db.close(true)
	})
})
