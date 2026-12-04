import Database from 'bun:sqlite'

// An output database's schema version, as one row in the same `Version (version TEXT)` table the
// Ontology uses. Unlike PRAGMA user_version, a row survives the SQL dump that loads outputs into D1,
// so live databases carry it too. Semver, like the Ontology: MAJOR for a breaking schema change,
// MINOR for an additive one. Copying a prior output forward keeps its tables as they were, so the
// plan fully rebuilds any output whose version differs from the one the code builds.
export const CREATE_VERSION_TABLE = 'CREATE TABLE IF NOT EXISTS Version (version TEXT NOT NULL) STRICT'

export function write_schema_version({ db, version }: {
	db: Database
	version: string
}) {
	db.run(CREATE_VERSION_TABLE)
	db.run('DELETE FROM Version')
	db.run('INSERT INTO Version (version) VALUES (?)', [version])
}

// Opened read-only, so the output needs journal_mode DELETE: a WAL-mode database can't be opened
// read-only without its -shm file. An output that can't be read this way (written in WAL mode, or
// without a Version table) has no known version, which the plan treats as needing a rebuild.
export function read_schema_version(path: string): string | undefined {
	let db: Database | undefined
	try {
		db = new Database(path, { readonly: true })
		return db.query<{ version: string }, []>('SELECT version FROM Version').get()?.version
	} catch {
		return undefined
	} finally {
		db?.close(true)
	}
}

// Ends a build: DELETE mode leaves a single self-contained file for the plan to read.
export function finish_output_journal(db: Database) {
	db.run('PRAGMA journal_mode = DELETE')
}
