import { $ } from 'bun'
import Database from 'bun:sqlite'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { strip_jsonc_comments } from '@tabitha/domain/patterns'
import { migrate_source_status } from './migrate_source_status'
import { load_verse_statuses, type VerseStatusRecord } from './kanboard_status'
import { bun_sqlite_runner, collecting_sql_runner, render_sql_file } from './sql_runner'
import { execute_file, to_d1_importable } from '../ontology/live'
import { BUCKET, PUBLIC_BASE_URL } from '../r2_sync'
import { create_logger } from '../log'

const log = create_logger('Status update')

const TOOLS_DIR = join(import.meta.dir, '../..')
const SOURCES_CONFIG = join(TOOLS_DIR, '../../apps/sources/wrangler.jsonc')
const MANIFEST = join(TOOLS_DIR, 'manifest.json')

/**
 * Brings a live Sources_Bible D1 database up to date with Kanboard, along with its raw database
 * and snapshot in R2, which TBTA reads and which have to match D1. With no argument it updates
 * the database production binds.
 *
 * usage: bun run migrate:status [d1_database_name]
 */
async function update_status(d1_database_name: string): Promise<void> {
	const verse_statuses = await load_verse_statuses()

	const raw_name = `${d1_database_name}.tabitha.sqlite`
	const raw_path = join(TOOLS_DIR, 'raw', raw_name)
	const snapshot_name = `${raw_name}.sql`
	const snapshot_path = join(TOOLS_DIR, 'snapshots', snapshot_name)
	const in_r2 = (JSON.parse(readFileSync(MANIFEST, 'utf8')) as { raw: string[] }).raw.includes(raw_name)

	// R2's copy is the one that matches D1, so start from it rather than from a local copy that an
	// earlier, interrupted update may already have changed.
	if (in_r2) {
		await download_raw({ raw_name, raw_path })
	} else if (!existsSync(raw_path)) {
		throw new Error(`${raw_name} is neither in manifest.json nor in raw/. Is "${d1_database_name}" a Sources_Bible database?`)
	}

	const { changed_verses, changed_chapters } = await apply_to_local_copy({ raw_path, verse_statuses })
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

	log.step(`Writing ${snapshot_name}...`)
	const sqlite_version = await $`sqlite3 --version`.text()
	const snapshot = to_d1_importable(await $`sqlite3 ${escape_off_args(sqlite_version)} ${raw_path} .dump`.text())
	if (snapshot.includes('unistr(')) {
		throw new Error(`The dump of ${raw_name} holds unistr() calls, which D1 rejects (sqlite3 ${sqlite_version.split(' ')[0]}). Nothing was uploaded to R2.`)
	}
	await Bun.write(snapshot_path, snapshot)

	if (in_r2) {
		for (const [key, file] of [[`raw/${raw_name}`, raw_path], [`snapshots/${snapshot_name}`, snapshot_path]]) {
			log.step(`Replacing ${key} in R2...`)
			await $`wrangler r2 object put ${BUCKET}/${key} --file ${file} --remote`.quiet()
		}
	} else {
		log.warn(`${raw_name} isn't in R2 yet, so only D1 and the local copies were updated. "bun run r2:push" uploads them.`)
	}

	log.summary()
}

/**
 * sqlite3 3.50 and later write control characters in a dump as unistr() calls, which D1 rejects,
 * unless told `--escape off`. Older versions, such as the one on GitHub's Ubuntu runners, don't
 * know that option and never write unistr().
 */
export function escape_off_args(sqlite_version: string): string[] {
	const [major, minor] = sqlite_version.split('.').map(Number)
	const supports_escape = major > 3 || major === 3 && minor >= 50
	return supports_escape ? ['--escape', 'off'] : []
}

async function download_raw({ raw_name, raw_path }: { raw_name: string, raw_path: string }): Promise<void> {
	log.step(`Downloading raw/${raw_name} from R2...`)
	const response = await fetch(`${PUBLIC_BASE_URL}/raw/${raw_name}`)
	if (!response.ok) throw new Error(`Failed to download raw/${raw_name}: HTTP ${response.status}`)

	// A leftover write-ahead log from an earlier open would be replayed into the fresh copy
	for (const sidecar of ['-wal', '-shm']) rmSync(`${raw_path}${sidecar}`, { force: true })
	await Bun.write(raw_path, await response.arrayBuffer())
}

/** Applies the statuses to the raw database and counts what that changed. */
async function apply_to_local_copy({ raw_path, verse_statuses }: {
	raw_path: string
	verse_statuses: VerseStatusRecord[]
}): Promise<{ changed_verses: number, changed_chapters: number }> {
	const db = new Database(raw_path)
	try {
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

		db.run('PRAGMA wal_checkpoint(TRUNCATE)')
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
