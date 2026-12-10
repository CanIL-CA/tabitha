import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { drop_private_tables, PRIVATE_TABLES } from './public_download'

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

describe('drop_private_tables', () => {
	it('leaves out the private tables and keeps the rest', () => {
		const db = create_ontology()

		drop_private_tables(db)

		expect(table_names(db).toSorted()).toEqual(['Concepts', 'Version'])
		expect(db.query('SELECT roots FROM Concepts').all()).toEqual([{ roots: 'love' }])
		db.close()
	})

	it('leaves no trace of a rejection reason in the uploaded file', async () => {
		const db = create_ontology()

		drop_private_tables(db)
		db.close()

		const file_text = await Bun.file(db_path).text()
		expect(file_text).not.toContain(REJECTION_REASON)
	})

	it('stops when a listed table is missing, rather than uploading without dropping it', () => {
		const db = create_ontology()
		db.run(`ALTER TABLE ${PRIVATE_TABLES[0]} RENAME TO Renamed_Table`)

		expect(() => drop_private_tables(db)).toThrow()
		db.close()
	})
})
