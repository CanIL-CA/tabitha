import Database from 'bun:sqlite'

// An output database's version, as one row in the same `Version (version TEXT)` table the Ontology
// uses, and with the same meaning (docs/decisions/0025-ontology-d1-single-source-of-truth.md):
// MAJOR.MINOR is the schema, PATCH is the content. A schema change bumps MINOR (additive) or MAJOR
// (breaking) and resets PATCH; applied content changes bump PATCH. Unlike PRAGMA user_version, the
// row survives the SQL dump that loads outputs into D1, so live databases carry it too.
//
// Copying a prior output forward keeps its tables as they were, so the plan fully rebuilds any
// output whose MAJOR.MINOR differs from the schema the code builds. PATCH never triggers a rebuild.
export const CREATE_VERSION_TABLE = 'CREATE TABLE IF NOT EXISTS Version (version TEXT NOT NULL) STRICT'

// Seeds only an empty table, so a copied-forward output keeps the PATCH it has accumulated.
export function write_schema_version({ db, schema }: {
	db: Database
	schema: string
}) {
	db.run(CREATE_VERSION_TABLE)
	db.run('INSERT INTO Version (version) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM Version)', [`${schema}.0`])
}

export function is_schema_version({ version, schema }: {
	version: string | undefined
	schema: string
}): boolean {
	return version?.split('.').slice(0, 2).join('.') === schema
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
