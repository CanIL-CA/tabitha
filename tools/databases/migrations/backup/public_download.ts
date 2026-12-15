import { Database } from 'bun:sqlite'
import { finish_output_journal } from '../schema_version'

/** Builds the file people download from a full D1 dump, and returns the version it holds. */
export async function build_public_download({ dump_path, download_path, private_tables }: {
	dump_path: string
	download_path: string
	private_tables: readonly string[]
}): Promise<string> {
	const db = new Database(download_path)

	try {
		// The dump runs as one call rather than split into statements: a note in Sources can hold a line
		// ending in a semicolon, which looks just like the end of a statement.
		db.run('PRAGMA journal_mode = WAL')
		db.run('BEGIN TRANSACTION')
		db.run(await Bun.file(dump_path).text())
		db.run('COMMIT')

		const version = db.query<{ version: string }, []>('SELECT version FROM Version').get()?.version
		if (!version) throw new Error(`${dump_path} has no version, so its backup can't be named.`)

		drop_private_tables({ db, tables: private_tables })

		// An upload reads only the main file, and a small database's rows can all still be in its -wal file.
		finish_output_journal(db)

		return version
	} finally {
		db.close(true)
	}
}

/** Drops the private tables, then vacuums so their rows don't linger in the file's free pages. */
export function drop_private_tables({ db, tables }: {
	db: Database
	tables: readonly string[]
}) {
	// No IF EXISTS: a renamed table should stop the backup, not slip into the download under its new name.
	for (const table of tables) {
		db.run(`DROP TABLE ${table}`)
	}
	db.run('VACUUM')
}
