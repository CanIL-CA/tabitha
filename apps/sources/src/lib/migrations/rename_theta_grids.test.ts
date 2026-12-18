import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const RENAME_MIGRATION = readFileSync(new URL('../../../migrations/sources/0002_rename_theta_grid_to_theta_grids.sql', import.meta.url), 'utf-8')

// Only the columns the migration reads or writes
function create_sources({ primary_ids, version }: { primary_ids: string[], version: string }) {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec(`
		CREATE TABLE Sources (id_primary TEXT, id_secondary INTEGER, id_tertiary INTEGER);
		CREATE TABLE ChapterStatus (id_primary TEXT, id_secondary INTEGER);
		CREATE TABLE Changes (id_primary TEXT, id_secondary INTEGER, id_tertiary INTEGER);
		CREATE TABLE Version (version TEXT);
	`)
	sqlite.prepare('INSERT INTO Version VALUES (?)').run(version)
	for (const id_primary of primary_ids) {
		sqlite.prepare('INSERT INTO Sources VALUES (?, 1, 1)').run(id_primary)
		sqlite.prepare('INSERT INTO ChapterStatus VALUES (?, 1)').run(id_primary)
		sqlite.prepare('INSERT INTO Changes VALUES (?, 1, 1)').run(id_primary)
	}
	return sqlite
}

function primary_ids_in({ sqlite, table }: { sqlite: DatabaseSync, table: string }): string[] {
	return sqlite.prepare(`SELECT id_primary FROM ${table} ORDER BY id_primary`).all().map(row => String(row.id_primary))
}

function version_of(sqlite: DatabaseSync): string {
	return String(sqlite.prepare('SELECT version FROM Version').get()?.version)
}

describe('0002_rename_theta_grid_to_theta_grids', () => {
	it('renames the Grammar Introduction section to the name TBTA looks for, in every table that names it', () => {
		const sqlite = create_sources({ primary_ids: ['Discourse', 'Theta Grid'], version: '1.4.0' })

		sqlite.exec(RENAME_MIGRATION)

		for (const table of ['Sources', 'ChapterStatus', 'Changes']) {
			expect(primary_ids_in({ sqlite, table })).toEqual(['Discourse', 'Theta Grids'])
		}
	})

	it('raises the patch version of the database that has the section', () => {
		const sqlite = create_sources({ primary_ids: ['Theta Grid'], version: '1.4.9' })

		sqlite.exec(RENAME_MIGRATION)

		expect(version_of(sqlite)).toBe('1.4.10')
	})

	it('leaves a database without the section as it was, version included', () => {
		const sqlite = create_sources({ primary_ids: ['Genesis'], version: '1.4.0' })

		sqlite.exec(RENAME_MIGRATION)

		expect(primary_ids_in({ sqlite, table: 'Sources' })).toEqual(['Genesis'])
		expect(version_of(sqlite)).toBe('1.4.0')
	})
})
