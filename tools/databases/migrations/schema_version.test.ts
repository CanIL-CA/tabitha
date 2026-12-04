import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import Database from 'bun:sqlite'
import { finish_output_journal, is_schema_version, read_schema_version, write_schema_version } from './schema_version'

let temp_dir: string

beforeEach(() => {
	temp_dir = mkdtempSync(join(tmpdir(), 'tabitha-schema-version-test-'))
})

afterEach(() => {
	rmSync(temp_dir, { recursive: true, force: true })
})

describe('the schema version', () => {
	it('reads back what was written, from a finished output opened read-only', () => {
		const path = join(temp_dir, 'output.tabitha.sqlite')
		const db = new Database(path)
		db.run('PRAGMA journal_mode = WAL')

		write_schema_version({ db, schema: '1.2' })
		finish_output_journal(db)
		db.close(true)

		expect(read_schema_version(path)).toBe('1.2.0')
	})

	it('keeps the content version a copied-forward output already has, as one row', () => {
		const db = new Database(':memory:')
		write_schema_version({ db, schema: '1.1' })
		db.run("UPDATE Version SET version = '1.1.37'")

		write_schema_version({ db, schema: '1.1' })

		expect(db.query('SELECT version FROM Version').all()).toEqual([{ version: '1.1.37' }])
	})

	it('matches a version on its MAJOR.MINOR, whatever its content PATCH', () => {
		expect(is_schema_version({ version: '1.0.0', schema: '1.0' })).toBe(true)
		expect(is_schema_version({ version: '1.0.37', schema: '1.0' })).toBe(true)
		expect(is_schema_version({ version: '1.1.0', schema: '1.0' })).toBe(false)
		expect(is_schema_version({ version: '2.0.0', schema: '1.0' })).toBe(false)
		expect(is_schema_version({ version: undefined, schema: '1.0' })).toBe(false)
	})

	it('has no version for an output without a Version table', () => {
		const path = join(temp_dir, 'old.tabitha.sqlite')
		const db = new Database(path)
		db.run('CREATE TABLE Sources (type TEXT)')
		db.close(true)

		expect(read_schema_version(path)).toBeUndefined()
	})

	it('has no version for a file that is not a database', () => {
		const path = join(temp_dir, 'garbage.tabitha.sqlite')
		Bun.write(path, 'not a database')

		expect(read_schema_version(path)).toBeUndefined()
	})
})
