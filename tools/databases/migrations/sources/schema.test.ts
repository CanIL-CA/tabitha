import { describe, expect, it } from 'bun:test'
import Database from 'bun:sqlite'
import { CREATE_CHAPTER_STATUS_TABLE, CREATE_SOURCES_TABLE } from './schema'

function sources_db(): Database {
	const db = new Database(':memory:')
	db.run(CREATE_SOURCES_TABLE)
	db.run(CREATE_CHAPTER_STATUS_TABLE)
	return db
}

describe('the Sources schema', () => {
	it('stores a numeric chapter and verse as integers', () => {
		const db = sources_db()

		db.run("INSERT INTO Sources VALUES ('Bible', 'Genesis', '1', '2', '', '', '', '')")

		expect(db.query('SELECT typeof(id_secondary) AS chapter, typeof(id_tertiary) AS verse FROM Sources').get()).toEqual({ chapter: 'integer', verse: 'integer' })
	})

	it('rejects a chapter or verse that is not a number', () => {
		const db = sources_db()

		expect(() => db.run("INSERT INTO Sources VALUES ('Bible', 'Genesis', 'one', '1', '', '', '', '')")).toThrow('cannot store TEXT value in INTEGER column')
		expect(() => db.run("INSERT INTO ChapterStatus VALUES ('Bible', 'Genesis', '1a', 'Not Started')")).toThrow('cannot store TEXT value in INTEGER column')
	})

	it('rejects a missing value', () => {
		const db = sources_db()

		expect(() => db.run("INSERT INTO Sources VALUES ('Bible', 'Genesis', 1, 1, NULL, '', '', '')")).toThrow('NOT NULL constraint failed')
	})
})
