import { describe, expect, it } from 'bun:test'
import Database from 'bun:sqlite'
import { migrate_source_status } from './migrate_source_status'
import type { SourceStatus, VerseStatusRecord } from './kanboard_status'
import { bun_sqlite_runner, collecting_sql_runner, render_sql_file } from './sql_runner'

function passage({ book, chapter, verses, status }: {
	book: string
	chapter: string
	verses?: [number, number]
	status: SourceStatus
}): VerseStatusRecord {
	return {
		range: { type: 'Bible', id_primary: book, id_secondary: chapter, id_tertiary_start: verses?.[0] ?? null, id_tertiary_end: verses?.[1] ?? null },
		status,
	}
}

describe('migrate_source_status', () => {
	it('applies statuses in-process against a bun:sqlite database via bun_sqlite_runner', async () => {
		const db = new Database(':memory:')
		db.run('CREATE TABLE Sources (type TEXT, id_primary TEXT, id_secondary TEXT, id_tertiary TEXT, status TEXT)')
		db.run("INSERT INTO Sources VALUES ('Bible', 'Genesis', '1', '1', '')")

		await migrate_source_status({ runner: bun_sqlite_runner(db), verse_statuses: [passage({ book: 'Genesis', chapter: '1', verses: [1, 10], status: 'Ready to Translate' })] })

		expect(db.query('SELECT status FROM Sources').get()).toEqual({ status: 'Ready to Translate' })
	})

	it('marks a verse no card covers Not Started, as a fresh build leaves its status empty', async () => {
		const db = new Database(':memory:')
		db.run('CREATE TABLE Sources (type TEXT, id_primary TEXT, id_secondary INTEGER, id_tertiary INTEGER, status TEXT)')
		db.run("INSERT INTO Sources VALUES ('Bible', 'Romans', 1, 16, ''), ('Bible', 'Romans', 1, 17, '')")

		await migrate_source_status({ runner: bun_sqlite_runner(db), verse_statuses: [passage({ book: 'Romans', chapter: '1', verses: [1, 16], status: 'Final Review in Progress' })] })

		expect(db.query('SELECT id_tertiary, status FROM Sources ORDER BY id_tertiary').all()).toEqual([
			{ id_tertiary: 16, status: 'Final Review in Progress' },
			{ id_tertiary: 17, status: 'Not Started' },
		])
	})

	it('resets a verse whose card no longer covers it, rather than keeping its old status', async () => {
		const db = new Database(':memory:')
		db.run('CREATE TABLE Sources (type TEXT, id_primary TEXT, id_secondary INTEGER, id_tertiary INTEGER, status TEXT)')
		db.run("INSERT INTO Sources VALUES ('Bible', 'Romans', 1, 17, 'Initial Analysis in Progress')")

		await migrate_source_status({ runner: bun_sqlite_runner(db), verse_statuses: [passage({ book: 'Romans', chapter: '1', verses: [1, 16], status: 'Final Review in Progress' })] })

		expect(db.query('SELECT status FROM Sources').get()).toEqual({ status: 'Not Started' })
	})

	it('gives a chapter with no card a Not Started row, so its book cannot read as finished', async () => {
		const db = new Database(':memory:')
		db.run('CREATE TABLE Sources (type TEXT, id_primary TEXT, id_secondary INTEGER, id_tertiary INTEGER, status TEXT)')
		db.run("INSERT INTO Sources VALUES ('Bible', 'Numbers', 28, 1, ''), ('Bible', 'Numbers', 29, 1, ''), ('Bible', 'Numbers', 29, 2, '')")

		await migrate_source_status({ runner: bun_sqlite_runner(db), verse_statuses: [passage({ book: 'Numbers', chapter: '28', status: 'Ready to Translate' })] })

		expect(db.query('SELECT id_primary, id_secondary, status FROM ChapterStatus ORDER BY id_secondary').all()).toEqual([
			{ id_primary: 'Numbers', id_secondary: 28, status: 'Ready to Translate' },
			{ id_primary: 'Numbers', id_secondary: 29, status: 'Not Started' },
		])
	})

	it('collects the same statements without executing them, and they apply cleanly when rendered and run against sqlite', async () => {
		const runner = collecting_sql_runner()
		await migrate_source_status({ runner, verse_statuses: [passage({ book: 'Genesis', chapter: '1', verses: [1, 10], status: 'Ready to Translate' })] })

		expect(runner.statements.length).toBeGreaterThan(0)

		const db = new Database(':memory:')
		db.run('CREATE TABLE Sources (type TEXT, id_primary TEXT, id_secondary TEXT, id_tertiary TEXT, status TEXT)')
		db.run("INSERT INTO Sources VALUES ('Bible', 'Genesis', '1', '1', '')")

		db.run(render_sql_file(runner.statements))

		expect(db.query('SELECT status FROM Sources').get()).toEqual({ status: 'Ready to Translate' })
		expect(db.query('SELECT * FROM ChapterStatus').all()).toEqual([
			{ type: 'Bible', id_primary: 'Genesis', id_secondary: 1, status: 'Ready to Translate' },
		])
	})

	it('produces identical Sources updates whether run via bun_sqlite_runner or collecting_sql_runner + render', async () => {
		const verse_statuses = [
			passage({ book: 'Genesis', chapter: '1', verses: [1, 10], status: 'Ready to Translate' }),
			passage({ book: 'Genesis', chapter: '1', verses: [11, 20], status: 'Initial Analysis in Progress' }),
		]

		function fresh_db() {
			const db = new Database(':memory:')
			db.run('CREATE TABLE Sources (type TEXT, id_primary TEXT, id_secondary TEXT, id_tertiary TEXT, status TEXT)')
			db.run("INSERT INTO Sources VALUES ('Bible', 'Genesis', '1', '5', '')")
			db.run("INSERT INTO Sources VALUES ('Bible', 'Genesis', '1', '15', '')")
			return db
		}

		const direct_db = fresh_db()
		await migrate_source_status({ runner: bun_sqlite_runner(direct_db), verse_statuses })

		const collecting = collecting_sql_runner()
		await migrate_source_status({ runner: collecting, verse_statuses })
		const rendered_db = fresh_db()
		rendered_db.run(render_sql_file(collecting.statements))

		const direct_rows = direct_db.query('SELECT id_tertiary, status FROM Sources ORDER BY id_tertiary').all()
		const rendered_rows = rendered_db.query('SELECT id_tertiary, status FROM Sources ORDER BY id_tertiary').all()
		expect(rendered_rows).toEqual(direct_rows)
	})
})
