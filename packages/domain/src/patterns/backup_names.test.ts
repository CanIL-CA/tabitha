import { describe, expect, test } from 'vitest'
import { backup_filename, backup_url, parse_backup_filename } from './backup_names'

describe('backup_url', () => {
	test("names the Ontology's backup the way TBTA's updater downloads it", () => {
		expect(backup_url({ database: 'Ontology', version: '3.0.9606' })).toBe('https://db-backups.tabitha.bible/Ontology_3-0-9606.tabitha.sqlite')
	})
})

describe('parse_backup_filename', () => {
	test('reads back the database and version a backup was named for', () => {
		for (const name of [{ database: 'Ontology', version: '4.6.1' }, { database: 'Sources_Bible', version: '1.3.12' }]) {
			expect(parse_backup_filename(backup_filename(name))).toEqual(name)
		}
	})

	test("rejects a file that isn't a versioned backup", () => {
		expect(parse_backup_filename('Ontology_4-6-1.tabitha.sqlite.sql')).toBeUndefined()
		expect(parse_backup_filename('Ontology_3-0-9533_fixture.tabitha.sqlite')).toBeUndefined()
		expect(parse_backup_filename('Bible.sqlite')).toBeUndefined()
	})
})
