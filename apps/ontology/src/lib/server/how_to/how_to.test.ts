import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { approve_how_to_change, count_how_to_changes_awaiting_approval, get_how_to_changes, get_pending_how_to_changes_for_entry, reject_how_to_change, submit_how_to_create, submit_how_to_delete, submit_how_to_update } from './how_to'
import { get_public_simplification_hints, get_simplification_hints } from '../ontology'
import type { OntologyUser } from '@tabitha/auth'
import type { HowToFields } from '#lib/types.js'

// Complex_Terms as the live database had it before migration 0006, with entries from the how-to sheet,
// beside the one concept among them that's in the Ontology
const SCHEMA_BEFORE_0006 = `
	CREATE TABLE Concepts (id TEXT, stem TEXT, sense TEXT, part_of_speech TEXT, level INTEGER);
	CREATE INDEX idx_concepts_stem ON Concepts (stem COLLATE NOCASE);
	INSERT INTO Concepts VALUES ('1', 'altar', 'A', 'Noun', 2);
	CREATE TABLE Complex_Terms (stem TEXT, sense TEXT, part_of_speech TEXT, structure TEXT, pairing TEXT, explication TEXT, ontology_status TEXT, level INTEGER, notes TEXT);
	CREATE INDEX idx_complex_terms_stem ON Complex_Terms (stem COLLATE NOCASE);
	CREATE TABLE Version (version TEXT);
	INSERT INTO Version VALUES ('4.3.3');
	INSERT INTO Complex_Terms VALUES ('altar', 'A', 'Noun', '', '', 'Generic: "structure [that people give gifts/sacrifices to God on]"', 'in ontology', 2, '');
	INSERT INTO Complex_Terms VALUES ('altar', 'A', 'Noun', 'altar of God//Yahweh', '', '"structure of God//Yahweh _optionalButImportant"', 'in ontology', 2, '');
	INSERT INTO Complex_Terms VALUES ('fellowship', '', 'Noun', 'X has fellowship with Y', '', 'X and Y spend time together', 'not used', -1, '');
`
const ALTAR_OF_GOD_ID = 2
const FELLOWSHIP_ID = 3

const MIGRATION_0006 = readFileSync(new URL('../../../../migrations/ontology/0006_how_to_editing.sql', import.meta.url), 'utf8')

// Changes isn't part of the how-to code, but migrations 0007 and 0008 move its workflow to events too
const CHANGE_EVENT_MIGRATIONS = [
	'CREATE TABLE Changes (id INTEGER PRIMARY KEY, concept_stem TEXT, concept_sense TEXT, concept_part_of_speech TEXT, action TEXT, data TEXT, suggested_by_id INTEGER, suggested_date TEXT, approved_by_id INTEGER, approved_date TEXT, applied_date TEXT, version TEXT)',
	...['0007_change_events.sql', '0008_drop_change_workflow_columns.sql']
		.map(file => readFileSync(new URL(`../../../../migrations/ontology/${file}`, import.meta.url), 'utf8')),
]

const REVIEWER: OntologyUser = { id: 7, email: 'reviewer@example.com', name: 'Reviewer', permissions: { has_protected_access: true, can_add: true, can_update: true } }
const MEMBER: OntologyUser = { id: 8, email: 'member@example.com', name: 'Member', permissions: { has_protected_access: true, can_add: false, can_update: false } }

const COVENANT: HowToFields = {
	stem: 'covenant',
	sense: '',
	part_of_speech: 'Noun',
	structure: 'X makes a covenant with Y',
	pairing: '',
	explication: 'X and Y promise each other to do certain things',
	notes: '',
}

const FELLOWSHIP: HowToFields = {
	stem: 'fellowship',
	sense: '',
	part_of_speech: 'Noun',
	structure: 'X has fellowship with Y',
	pairing: '',
	explication: 'X and Y spend time together',
	notes: '',
}

/**
 * An in-memory SQLite database with migrations 0006 to 0008 applied, wrapped in the slice of D1's session API
 * the how-to code uses. Like D1, a batch runs as one transaction on one connection.
 */
function create_test_db({ later_migrations = CHANGE_EVENT_MIGRATIONS }: { later_migrations?: string[] } = {}): { db: D1DatabaseSession, query: <T>(sql: string) => T[] } {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec(SCHEMA_BEFORE_0006)
	sqlite.exec(MIGRATION_0006)
	for (const migration of later_migrations) sqlite.exec(migration)

	function statement({ sql, params = [] }: { sql: string, params?: SQLInputValue[] }) {
		return {
			sql,
			params,
			bind: (...bound: SQLInputValue[]) => statement({ sql, params: bound }),
			first: async (column?: string) => {
				const row = sqlite.prepare(sql).get(...params) as Record<string, unknown> | undefined
				return (column && row ? row[column] : row) ?? null
			},
			all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
			run: async () => ({ meta: { last_row_id: Number(sqlite.prepare(sql).run(...params).lastInsertRowid) } }),
		}
	}

	async function batch(statements: { sql: string, params: SQLInputValue[] }[]) {
		sqlite.exec('BEGIN')
		try {
			for (const { sql, params } of statements) sqlite.prepare(sql).run(...params)
			sqlite.exec('COMMIT')
		} catch (error) {
			sqlite.exec('ROLLBACK')
			throw error
		}
		return []
	}

	return {
		db: { prepare: (sql: string) => statement({ sql }), batch } as unknown as D1DatabaseSession,
		query: <T>(sql: string) => sqlite.prepare(sql).all() as T[],
	}
}

async function only_pending_change(db: D1DatabaseSession) {
	const pending = (await get_how_to_changes(db)).filter(change => !change.approved_by)
	expect(pending).toHaveLength(1)
	return pending[0]
}

describe('migration 0006', () => {
	it('numbers the existing entries and drops the status and level the Sheet tracked', () => {
		const { query } = create_test_db()

		expect(query<{ name: string }>("SELECT name FROM pragma_table_info('Complex_Terms')").map(column => column.name))
			.toEqual(['id', 'stem', 'sense', 'part_of_speech', 'structure', 'pairing', 'explication', 'notes'])
		expect(query('SELECT id, stem, structure FROM Complex_Terms ORDER BY id')).toEqual([
			{ id: 1, stem: 'altar', structure: '' },
			{ id: ALTAR_OF_GOD_ID, stem: 'altar', structure: 'altar of God//Yahweh' },
			{ id: FELLOWSHIP_ID, stem: 'fellowship', structure: 'X has fellowship with Y' },
		])
	})

	it('keeps the case-insensitive stem index and bumps the minor version', () => {
		const { query } = create_test_db({ later_migrations: [] })

		expect(query("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'Complex_Terms'")).toEqual([{ name: 'idx_complex_terms_stem' }])
		expect(query('SELECT version FROM Version')).toEqual([{ version: '4.4.0' }])
	})
})

describe('migrations 0007 and 0008', () => {
	it("turn each how-to change's workflow columns into events and a status, and drop the columns", () => {
		const sqlite = new DatabaseSync(':memory:')
		sqlite.exec(SCHEMA_BEFORE_0006)
		sqlite.exec(MIGRATION_0006)
		sqlite.exec(`INSERT INTO How_To_Changes (id, stem, sense, part_of_speech, structure, action, data, suggested_by_id, suggested_date, approved_by_id, approved_date) VALUES
			(1, 'covenant', '', 'Noun', '', 'create', '{}', 8, '2026-12-01T00:00:00.000Z', NULL, NULL),
			(2, 'fellowship', '', 'Noun', '', 'update', '{}', 8, '2026-12-01T01:00:00.000Z', 7, '2026-12-02T00:00:00.000Z'),
			(3, 'altar', 'A', 'Noun', '', 'update', '{}', NULL, NULL, 7, '2026-12-03T00:00:00.000Z')`)

		for (const migration of CHANGE_EVENT_MIGRATIONS) sqlite.exec(migration)

		expect(sqlite.prepare('SELECT change_id, event, user_id, date FROM How_To_Change_Events ORDER BY id').all()).toEqual([
			{ change_id: 1, event: 'suggested', user_id: 8, date: '2026-12-01T00:00:00.000Z' },
			{ change_id: 2, event: 'suggested', user_id: 8, date: '2026-12-01T01:00:00.000Z' },
			{ change_id: 2, event: 'approved', user_id: 7, date: '2026-12-02T00:00:00.000Z' },
			{ change_id: 3, event: 'approved', user_id: 7, date: '2026-12-03T00:00:00.000Z' },
		])
		expect(sqlite.prepare('SELECT id, status FROM How_To_Changes ORDER BY id').all()).toEqual([
			{ id: 1, status: 'suggested' },
			{ id: 2, status: 'approved' },
			{ id: 3, status: 'approved' },
		])
		expect(sqlite.prepare('PRAGMA table_info(How_To_Changes)').all().map(column => (column as { name: string }).name)).toEqual([
			'id', 'how_to_id', 'stem', 'sense', 'part_of_speech', 'structure', 'action', 'data', 'status',
		])
	})
})

describe('adding an entry', () => {
	it("applies a reviewer's new entry straight away and points its change at it", async () => {
		const { db, query } = create_test_db()

		expect(await submit_how_to_create({ db, user: REVIEWER, fields: COVENANT })).toBe(true)

		const [entry] = query<{ id: number, stem: string }>("SELECT id, stem FROM Complex_Terms WHERE stem = 'covenant'")
		const [change] = await get_how_to_changes(db)
		expect(change).toMatchObject({ action: 'create', how_to_id: entry.id, suggested_by: null, approved_by: { id: REVIEWER.id } })
	})

	it("holds a member's new entry until a reviewer approves it", async () => {
		const { db, query } = create_test_db()

		expect(await submit_how_to_create({ db, user: MEMBER, fields: COVENANT })).toBe(false)
		expect(query("SELECT id FROM Complex_Terms WHERE stem = 'covenant'")).toEqual([])
		expect(await count_how_to_changes_awaiting_approval({ db, can_update: true })).toBe(1)

		const approved = await approve_how_to_change({ db, user: REVIEWER, id: (await only_pending_change(db)).id })

		expect(query("SELECT id FROM Complex_Terms WHERE stem = 'covenant'")).toEqual([{ id: approved.how_to_id }])
		expect(approved.approved_by).toMatchObject({ id: REVIEWER.id })
		expect(await count_how_to_changes_awaiting_approval({ db, can_update: true })).toBe(0)
	})

	it("records the member's suggestion and the reviewer's approval as events", async () => {
		const { db, query } = create_test_db()
		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT })

		await approve_how_to_change({ db, user: REVIEWER, id: (await only_pending_change(db)).id })

		expect(query('SELECT event, user_id FROM How_To_Change_Events ORDER BY id')).toEqual([
			{ event: 'suggested', user_id: MEMBER.id },
			{ event: 'approved', user_id: REVIEWER.id },
		])
		expect(query('SELECT status FROM How_To_Changes')).toEqual([{ status: 'approved' }])
	})

	it("accepts a new entry for a concept's term", async () => {
		const { db, query } = create_test_db()

		await submit_how_to_create({ db, user: REVIEWER, fields: { ...COVENANT, stem: 'altar', sense: 'A', structure: 'altar of stones' } })

		expect(query("SELECT stem, sense FROM Complex_Terms WHERE structure = 'altar of stones'")).toEqual([{ stem: 'altar', sense: 'A' }])
	})

	it('refuses a sense the Ontology has no concept for, leaving nothing to approve', async () => {
		const { db } = create_test_db()

		await expect(submit_how_to_create({ db, user: MEMBER, fields: { ...COVENANT, sense: 'A' } })).rejects.toMatchObject({ status: 400 })
		await expect(submit_how_to_create({ db, user: MEMBER, fields: { ...COVENANT, stem: 'Altar', sense: 'A' } })).rejects.toMatchObject({ status: 400 })
		expect(await get_how_to_changes(db)).toEqual([])
	})
})

describe('editing an entry', () => {
	it('records only the fields a member changed, and applies them once approved', async () => {
		const { db, query } = create_test_db()
		const fields = { ...FELLOWSHIP, explication: 'X and Y are friends' }

		await submit_how_to_update({ db, user: MEMBER, fields, id: FELLOWSHIP_ID })
		const pending = await only_pending_change(db)

		expect(pending.data).toEqual({ explication: { old: FELLOWSHIP.explication, value: 'X and Y are friends' } })
		expect(pending.entry).toEqual({ stem: 'fellowship', sense: '', part_of_speech: 'Noun', structure: FELLOWSHIP.structure })
		expect(await get_pending_how_to_changes_for_entry({ db, how_to_id: FELLOWSHIP_ID })).toHaveLength(1)
		expect(query(`SELECT explication FROM Complex_Terms WHERE id = ${FELLOWSHIP_ID}`)).toEqual([{ explication: FELLOWSHIP.explication }])

		await approve_how_to_change({ db, user: REVIEWER, id: pending.id })

		expect(query(`SELECT structure, explication FROM Complex_Terms WHERE id = ${FELLOWSHIP_ID}`)).toEqual([{ structure: FELLOWSHIP.structure, explication: 'X and Y are friends' }])
	})

	it("refuses an edit that changes the entry's term", async () => {
		const { db } = create_test_db()

		await expect(submit_how_to_update({ db, user: REVIEWER, fields: { ...FELLOWSHIP, sense: 'A' }, id: FELLOWSHIP_ID })).rejects.toMatchObject({ status: 400 })
	})

	it('refuses an edit that changes nothing', async () => {
		const { db } = create_test_db()

		await expect(submit_how_to_update({ db, user: REVIEWER, fields: FELLOWSHIP, id: FELLOWSHIP_ID })).rejects.toMatchObject({ status: 400 })
	})

	it('refuses to approve an edit to an entry deleted since, leaving it waiting', async () => {
		const { db } = create_test_db()
		await submit_how_to_update({ db, user: MEMBER, fields: { ...FELLOWSHIP, explication: 'X and Y are friends' }, id: FELLOWSHIP_ID })
		await submit_how_to_delete({ db, user: REVIEWER, id: FELLOWSHIP_ID })

		await expect(approve_how_to_change({ db, user: REVIEWER, id: (await only_pending_change(db)).id })).rejects.toMatchObject({ status: 409 })
		expect(await count_how_to_changes_awaiting_approval({ db, can_update: true })).toBe(1)
	})
})

describe('deleting an entry', () => {
	it('removes the entry and keeps its content in the history', async () => {
		const { db, query } = create_test_db()

		expect(await submit_how_to_delete({ db, user: REVIEWER, id: FELLOWSHIP_ID })).toBe(true)

		expect(query(`SELECT id FROM Complex_Terms WHERE id = ${FELLOWSHIP_ID}`)).toEqual([])
		const [change] = await get_how_to_changes(db)
		expect(change.action).toBe('delete')
		expect(change.data.explication).toEqual({ old: FELLOWSHIP.explication, value: FELLOWSHIP.explication })
	})
})

describe("the suggester's comment", () => {
	it("is kept on a member's new entry as the suggestion's note, apart from the entry", async () => {
		const { db, query } = create_test_db()

		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT, comment: '  Genesis 9:9 uses it this way.  ' })

		const change = await only_pending_change(db)
		expect(change.comment).toBe('Genesis 9:9 uses it this way.')
		expect(change.data).not.toHaveProperty('comment')
		expect(query('SELECT event, note FROM How_To_Change_Events')).toEqual([{ event: 'suggested', note: 'Genesis 9:9 uses it this way.' }])
	})

	it('is kept on a suggested edit and a suggested deletion', async () => {
		const { db } = create_test_db()

		await submit_how_to_update({ db, user: MEMBER, fields: { ...FELLOWSHIP, explication: 'X and Y are friends' }, comment: 'Simpler wording', id: FELLOWSHIP_ID })
		await submit_how_to_delete({ db, user: MEMBER, comment: 'Duplicates the friendship entry', id: FELLOWSHIP_ID })

		const comments = (await get_how_to_changes(db)).map(change => ({ action: change.action, comment: change.comment }))
		expect(comments).toEqual(expect.arrayContaining([
			{ action: 'update', comment: 'Simpler wording' },
			{ action: 'delete', comment: 'Duplicates the friendship entry' },
		]))
	})

	it('is recorded as none when it is blank', async () => {
		const { db, query } = create_test_db()

		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT, comment: ' ' })

		expect(await only_pending_change(db)).not.toHaveProperty('comment')
		expect(query('SELECT note FROM How_To_Change_Events')).toEqual([{ note: null }])
	})

	it('is not kept on a change applied straight away, since there is no reviewer to read it', async () => {
		const { db, query } = create_test_db()

		await submit_how_to_create({ db, user: REVIEWER, fields: COVENANT, comment: 'Genesis 9:9 uses it this way.' })

		const [change] = await get_how_to_changes(db)
		expect(change).not.toHaveProperty('comment')
		expect(query('SELECT note FROM How_To_Change_Events')).toEqual([{ note: null }])
	})
})

describe('approving', () => {
	it('is refused to someone who cannot update concepts', async () => {
		const { db } = create_test_db()
		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT })

		await expect(approve_how_to_change({ db, user: MEMBER, id: (await only_pending_change(db)).id })).rejects.toMatchObject({ status: 403 })
	})

	it('has nothing to count for someone who cannot approve', async () => {
		const { db } = create_test_db()
		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT })

		expect(await count_how_to_changes_awaiting_approval({ db, can_update: false })).toBeNull()
	})
})

describe('rejecting', () => {
	it("closes a member's suggestion without applying it, keeping the reviewer's reason", async () => {
		const { db, query } = create_test_db()
		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT })

		const rejected = await reject_how_to_change({ db, user: REVIEWER, id: (await only_pending_change(db)).id, reason: '  Covered by the agreement entry.  ' })

		expect(rejected).toMatchObject({ rejected_by: { id: REVIEWER.id }, rejection_reason: 'Covered by the agreement entry.', approved_by: null })
		expect(query("SELECT id FROM Complex_Terms WHERE stem = 'covenant'")).toEqual([])
		expect(await count_how_to_changes_awaiting_approval({ db, can_update: true })).toBe(0)
		expect(query('SELECT event, user_id, note FROM How_To_Change_Events ORDER BY id')).toEqual([
			{ event: 'suggested', user_id: MEMBER.id, note: null },
			{ event: 'rejected', user_id: REVIEWER.id, note: 'Covered by the agreement entry.' },
		])
		expect(query('SELECT status FROM How_To_Changes')).toEqual([{ status: 'rejected' }])
	})

	it('records no reason when it is blank', async () => {
		const { db } = create_test_db()
		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT })

		const rejected = await reject_how_to_change({ db, user: REVIEWER, id: (await only_pending_change(db)).id, reason: ' ' })

		expect(rejected).not.toHaveProperty('rejection_reason')
	})

	it("takes a suggested edit out of the entry's pending changes, and it can no longer be approved", async () => {
		const { db, query } = create_test_db()
		await submit_how_to_update({ db, user: MEMBER, fields: { ...FELLOWSHIP, explication: 'X and Y are friends' }, id: FELLOWSHIP_ID })
		const { id } = await only_pending_change(db)

		await reject_how_to_change({ db, user: REVIEWER, id })

		expect(await get_pending_how_to_changes_for_entry({ db, how_to_id: FELLOWSHIP_ID })).toEqual([])
		await expect(approve_how_to_change({ db, user: REVIEWER, id })).rejects.toHaveProperty('status')
		expect(query(`SELECT explication FROM Complex_Terms WHERE id = ${FELLOWSHIP_ID}`)).toEqual([{ explication: FELLOWSHIP.explication }])
	})

	it('is refused to someone who cannot update concepts, leaving the suggestion waiting', async () => {
		const { db } = create_test_db()
		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT })

		await expect(reject_how_to_change({ db, user: MEMBER, id: (await only_pending_change(db)).id })).rejects.toMatchObject({ status: 403 })
		expect(await count_how_to_changes_awaiting_approval({ db, can_update: true })).toBe(1)
	})

	it('is refused, with 409, for a change no longer waiting for review', async () => {
		const { db } = create_test_db()
		await submit_how_to_create({ db, user: MEMBER, fields: COVENANT })
		const { id } = await only_pending_change(db)
		await reject_how_to_change({ db, user: REVIEWER, id, reason: 'First' })
		await submit_how_to_create({ db, user: REVIEWER, fields: FELLOWSHIP })
		const [applied_directly] = await get_how_to_changes(db)

		await expect(reject_how_to_change({ db, user: REVIEWER, id, reason: 'Second' })).rejects.toMatchObject({ status: 409 })
		await expect(reject_how_to_change({ db, user: REVIEWER, id: applied_directly.id })).rejects.toMatchObject({ status: 409 })
		expect((await get_how_to_changes(db)).find(change => change.id === id)?.rejection_reason).toBe('First')
	})

	it('is refused, with 404, for a change that does not exist', async () => {
		const { db } = create_test_db()

		await expect(reject_how_to_change({ db, user: REVIEWER, id: 99 })).rejects.toMatchObject({ status: 404 })
	})
})

describe('the public simplification_hints API', () => {
	it("takes each hint's status and level from its concept, or marks the term as not in the Ontology", async () => {
		const { db } = create_test_db()

		const hints = await get_public_simplification_hints(db)({ q: '%', scope: 'stems', category: 'all' })
		const fellowship_hints = await get_public_simplification_hints(db)({ q: 'fellowship', scope: 'stems', category: 'all' })

		expect([...hints, ...fellowship_hints].map(({ stem, structure, ontology_status, level }) => ({ stem, structure, ontology_status, level }))).toEqual([
			{ stem: 'altar', structure: '', ontology_status: 'in ontology', level: 2 },
			{ stem: 'altar', structure: 'altar of God//Yahweh', ontology_status: 'in ontology', level: 2 },
			{ stem: 'fellowship', structure: 'X has fellowship with Y', ontology_status: 'not used', level: -1 },
		])
	})

	it('leaves out the id the app uses for its edit links', async () => {
		const { db } = create_test_db()

		const [hint] = await get_public_simplification_hints(db)({ q: 'fellowship', scope: 'stems', category: 'all' })

		expect(hint).not.toHaveProperty('id')
	})
})

describe('concept cards', () => {
	it('get each how-to entry with its id, so it can be edited', async () => {
		const { db } = create_test_db()

		const hints = await get_simplification_hints(db)({ q: 'altar', scope: 'stems', category: 'all' })

		expect(hints.map(({ id, structure }) => ({ id, structure }))).toEqual([
			{ id: 1, structure: '' },
			{ id: ALTAR_OF_GOD_ID, structure: 'altar of God//Yahweh' },
		])
	})
})
