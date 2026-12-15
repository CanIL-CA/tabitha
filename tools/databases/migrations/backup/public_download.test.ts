import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BACKUP_DATABASES } from './databases'
import { build_public_download, drop_private_tables } from './public_download'

const ONTOLOGY_PRIVATE_TABLES = BACKUP_DATABASES.find(database => database.name === 'Ontology')!.private_tables

const REJECTION_REASON = 'Already covered by love-A, see John 3:16'

let temp_dir: string
let db_path: string

beforeEach(() => {
	temp_dir = mkdtempSync(join(tmpdir(), 'public-download-'))
	db_path = join(temp_dir, 'Ontology.sqlite')
})

afterEach(() => {
	rmSync(temp_dir, { recursive: true, force: true })
})

function create_ontology() {
	const db = new Database(db_path)
	db.run('PRAGMA journal_mode = WAL;')
	// macOS builds zero deleted pages by default; the Linux runner that makes the backup may not
	db.run('PRAGMA secure_delete = 0')
	db.run('CREATE TABLE Concepts (id INTEGER PRIMARY KEY, roots TEXT)')
	db.run(`INSERT INTO Concepts (roots) VALUES ('love')`)
	db.run('CREATE TABLE Version (version TEXT)')
	db.run(`INSERT INTO Version (version) VALUES ('4.6.1')`)
	db.run('CREATE TABLE Changes (id INTEGER PRIMARY KEY, status TEXT)')
	db.run('CREATE TABLE Change_Events (id INTEGER PRIMARY KEY, change_id INTEGER, event TEXT, note TEXT)')
	db.run('CREATE TABLE How_To_Changes (id INTEGER PRIMARY KEY, status TEXT)')
	db.run('CREATE TABLE How_To_Change_Events (id INTEGER PRIMARY KEY, change_id INTEGER, event TEXT, note TEXT)')
	db.run('CREATE TABLE Complex_Terms (id INTEGER PRIMARY KEY, term TEXT)')
	db.run(`INSERT INTO Changes (status) VALUES ('rejected')`)
	db.run(`INSERT INTO Change_Events (change_id, event, note) VALUES (1, 'rejected', '${REJECTION_REASON}')`)
	return db
}

function table_names(db: Database) {
	return db.query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map(row => row.name)
}

describe('build_public_download', () => {
	const SOURCES_PRIVATE_TABLES = BACKUP_DATABASES.find(database => database.name === 'Sources_GrammarIntroduction')!.private_tables
	const NOTE = 'Check the adjective;\nsee Clauses 1:111'

	// As small as the real Grammar Introduction: SQLite keeps this few pages in the -wal file until it's closed
	const SOURCES_DUMP = `
		PRAGMA defer_foreign_keys=TRUE;
		CREATE TABLE Sources (id_primary TEXT NOT NULL, id_secondary INTEGER NOT NULL, id_tertiary INTEGER NOT NULL, notes TEXT NOT NULL) STRICT;
		INSERT INTO Sources VALUES('Clauses',1,1,'${NOTE}');
		CREATE TABLE Changes (id INTEGER PRIMARY KEY, notes TEXT) STRICT;
		CREATE TABLE ChangeBatches (id INTEGER PRIMARY KEY, comment TEXT NOT NULL) STRICT;
		CREATE TABLE Version (version TEXT NOT NULL, ontology_version TEXT) STRICT;
		INSERT INTO Version VALUES('1.3.0','4.6.1');
	`

	async function build(dump: string) {
		const dump_path = join(temp_dir, 'dump.sql')
		const download_path = join(temp_dir, 'download.sqlite')
		await Bun.write(dump_path, dump)
		const version = await build_public_download({ dump_path, download_path, private_tables: SOURCES_PRIVATE_TABLES })
		return { version, download_path }
	}

	it("leaves a small text's rows in the one file that gets uploaded", async () => {
		const { version, download_path } = await build(SOURCES_DUMP)

		const uploaded_path = join(temp_dir, 'uploaded.sqlite')
		copyFileSync(download_path, uploaded_path)
		const uploaded = new Database(uploaded_path, { readonly: true })

		expect(version).toBe('1.3.0')
		expect(table_names(uploaded).toSorted()).toEqual(['Sources', 'Version'])
		expect(uploaded.query('SELECT id_primary, notes FROM Sources').all()).toEqual([{ id_primary: 'Clauses', notes: NOTE }])
		uploaded.close()
	})

	it("stops when the database has no version, since the file couldn't be named", async () => {
		const dump = SOURCES_DUMP.replace(`INSERT INTO Version VALUES('1.3.0','4.6.1');`, '')

		await expect(build(dump)).rejects.toThrow(/has no version/)
	})
})

describe('drop_private_tables', () => {
	it('leaves out the private tables and keeps the rest', () => {
		const db = create_ontology()

		drop_private_tables({ db, tables: ONTOLOGY_PRIVATE_TABLES })

		expect(table_names(db).toSorted()).toEqual(['Concepts', 'Version'])
		expect(db.query('SELECT roots FROM Concepts').all()).toEqual([{ roots: 'love' }])
		db.close()
	})

	it('leaves no trace of a rejection reason in the uploaded file', async () => {
		const db = create_ontology()

		drop_private_tables({ db, tables: ONTOLOGY_PRIVATE_TABLES })
		db.close()

		const file_text = await Bun.file(db_path).text()
		expect(file_text).not.toContain(REJECTION_REASON)
	})

	it('stops when a listed table is missing, rather than uploading without dropping it', () => {
		const db = create_ontology()
		db.run(`ALTER TABLE ${ONTOLOGY_PRIVATE_TABLES[0]} RENAME TO Renamed_Table`)

		expect(() => drop_private_tables({ db, tables: ONTOLOGY_PRIVATE_TABLES })).toThrow()
		db.close()
	})
})
