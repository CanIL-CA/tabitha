import Database from 'bun:sqlite'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { strip_jsonc_comments } from '@tabitha/domain/patterns'
import { migrate_source_status } from './migrate_source_status'
import { load_verse_statuses, type VerseStatusRecord } from './kanboard_status'
import { CREATE_CHAPTER_STATUS_TABLE, CREATE_SOURCES_TABLE } from './schema'
import { bun_sqlite_runner, collecting_sql_runner, render_sql_file } from './sql_runner'
import { execute_file, query_remote } from '../ontology/live'
import { create_logger } from '../log'

const log = create_logger('Status update')

const TOOLS_DIR = join(import.meta.dir, '../..')
const SOURCES_CONFIG = join(TOOLS_DIR, '../../apps/sources/wrangler.jsonc')

type VerseStatusRow = {
	type: string
	id_primary: string
	id_secondary: number
	id_tertiary: number
	status: string
}

type ChapterStatusRow = {
	type: string
	id_primary: string
	id_secondary: number
	status: string
}

export type CurrentStatuses = {
	verses: VerseStatusRow[]
	chapters: ChapterStatusRow[]
}

/**
 * Brings a live Sources_Bible D1 database up to date with Kanboard. The live database is the source
 * of truth (docs/decisions/0030-sources-d1-source-of-truth.md), so only it is read and written. With
 * no argument it updates the database production binds.
 *
 * usage: bun run migrate:status [d1_database_name]
 */
async function update_status(d1_database_name: string): Promise<void> {
	const verse_statuses = await load_verse_statuses()

	log.step(`Reading the current statuses in ${d1_database_name}...`)
	const current = await read_current_statuses(d1_database_name)

	const { changed_verses, changed_chapters } = await count_status_changes({ current, verse_statuses })
	if (changed_verses === 0 && changed_chapters === 0) {
		log.success(`${d1_database_name} already matches Kanboard; nothing to update.`)
		return
	}
	log.step(`Kanboard changed the status of ${changed_verses} verse(s) and ${changed_chapters} chapter(s).`)

	const runner = collecting_sql_runner()
	await migrate_source_status({ runner, verse_statuses })
	const sql_file = join(TOOLS_DIR, `raw/.status-update-${d1_database_name}.sql`)
	await Bun.write(sql_file, render_sql_file(runner.statements))
	log.step(`Applying ${runner.statements.length} status statement(s) to D1 database ${d1_database_name}...`)
	await execute_file({ database_name: d1_database_name, file: sql_file })
	rmSync(sql_file)

	log.summary()
}

async function read_current_statuses(database_name: string): Promise<CurrentStatuses> {
	const [verses, chapters] = await Promise.all([
		query_remote<VerseStatusRow>({ database_name, query: 'SELECT type, id_primary, id_secondary, id_tertiary, status FROM Sources' }),
		query_remote<ChapterStatusRow>({ database_name, query: 'SELECT type, id_primary, id_secondary, status FROM ChapterStatus' }),
	])
	return { verses, chapters }
}

/**
 * How many verse and chapter statuses Kanboard would change. Applies the statuses to an in-memory
 * copy of the current ones, the same statements that then go to D1, and compares.
 */
export async function count_status_changes({ current, verse_statuses }: {
	current: CurrentStatuses
	verse_statuses: VerseStatusRecord[]
}): Promise<{ changed_verses: number, changed_chapters: number }> {
	const db = new Database(':memory:')
	try {
		db.run(CREATE_SOURCES_TABLE)
		db.run(CREATE_CHAPTER_STATUS_TABLE)
		const insert_verse = db.prepare("INSERT INTO Sources VALUES (?, ?, ?, ?, '', '', ?, '')")
		const insert_chapter = db.prepare('INSERT INTO ChapterStatus VALUES (?, ?, ?, ?)')
		db.transaction(() => {
			for (const { type, id_primary, id_secondary, id_tertiary, status } of current.verses) insert_verse.run(type, id_primary, id_secondary, id_tertiary, status)
			for (const { type, id_primary, id_secondary, status } of current.chapters) insert_chapter.run(type, id_primary, id_secondary, status)
		})()

		db.run('CREATE TEMP TABLE previous_verses AS SELECT rowid AS source_rowid, status FROM Sources')
		db.run('CREATE TEMP TABLE previous_chapters AS SELECT * FROM ChapterStatus')

		await migrate_source_status({ runner: bun_sqlite_runner(db), verse_statuses })

		const { changed_verses } = db.query<{ changed_verses: number }, []>(`
			SELECT COUNT(*) AS changed_verses
			FROM Sources
				JOIN previous_verses ON previous_verses.source_rowid = Sources.rowid
			WHERE Sources.status IS NOT previous_verses.status
		`).get()!
		// Chapters whose status is new or different, plus chapters that lost their row
		const { changed_chapters } = db.query<{ changed_chapters: number }, []>(`
			SELECT
				(SELECT COUNT(*) FROM (SELECT * FROM ChapterStatus EXCEPT SELECT * FROM previous_chapters))
				+ (SELECT COUNT(*) FROM (SELECT type, id_primary, id_secondary FROM previous_chapters EXCEPT SELECT type, id_primary, id_secondary FROM ChapterStatus))
				AS changed_chapters
		`).get()!

		return { changed_verses, changed_chapters }
	} finally {
		db.close(true)
	}
}

function production_database_name(): string {
	const config = JSON.parse(strip_jsonc_comments(readFileSync(SOURCES_CONFIG, 'utf8'))) as { d1_databases?: { binding: string, database_name: string }[] }
	const name = config.d1_databases?.find(entry => entry.binding === 'DB_Sources_Bible')?.database_name
	if (!name) throw new Error(`No top-level DB_Sources_Bible binding in ${SOURCES_CONFIG}.`)
	return name
}

if (import.meta.main) {
	await update_status(Bun.argv[2] || production_database_name())
}
