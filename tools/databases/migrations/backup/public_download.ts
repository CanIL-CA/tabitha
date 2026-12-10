import type { Database } from 'bun:sqlite'

// Left out of the public download, which TBTA's updater installs. TBTA reads none of them, and the
// change tables hold suggesters' comments and rejection reasons that the website keeps private.
export const PRIVATE_TABLES = ['Changes', 'Change_Events', 'How_To_Changes', 'How_To_Change_Events', 'Complex_Terms']

/** Drops the private tables, then vacuums so their rows don't linger in the file's free pages. */
export function drop_private_tables(db: Database) {
	// No IF EXISTS: a renamed table should stop the backup, not slip into the download under its new name.
	for (const table of PRIVATE_TABLES) {
		db.run(`DROP TABLE ${table}`)
	}
	db.run('VACUUM')
}
