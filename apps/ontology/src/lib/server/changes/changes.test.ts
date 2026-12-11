import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import type { OntologyUser } from '@tabitha/auth'
import { get_concept_for_update } from './concepts'
import type { OntologyChange, ConceptCreateData } from '#lib/types.js'
import {
	apply_change_directly,
	apply_pending_changes,
	approve_change,
	can_approve_change,
	can_edit_change,
	count_changes_awaiting_approval,
	edit_suggested_change,
	get_all_changes,
	get_and_validate_change,
	get_change,
	get_change_from_url,
	get_pending_changes_for_concept,
	get_version_applied_date,
	reject_change,
	suggest_change,
	without_review_notes,
} from './changes'

// The tables changes.ts and the modules it calls read and write, as they're defined in the Ontology
// snapshots (tools/databases/snapshots) before migrations 0007 and 0008, with the Version row set to what that snapshot had.
const SCHEMA = `
	CREATE TABLE Concepts (id INTEGER, stem TEXT, sense TEXT, part_of_speech TEXT, occurrences INTEGER, gloss TEXT, brief_gloss TEXT, note TEXT, categorization TEXT, curated_examples TEXT, level INTEGER);
	CREATE TABLE Changes (id INTEGER PRIMARY KEY, concept_stem TEXT, concept_sense TEXT, concept_part_of_speech TEXT, action TEXT, data TEXT, suggested_by_id INTEGER, suggested_date TEXT, approved_by_id INTEGER, approved_date TEXT, applied_date TEXT, version TEXT);
	CREATE TABLE Complex_Terms (stem TEXT, sense TEXT, part_of_speech TEXT, structure TEXT, pairing TEXT, explication TEXT, ontology_status TEXT, level INTEGER, notes TEXT);
	CREATE TABLE How_To_Changes (id INTEGER PRIMARY KEY, how_to_id INTEGER, stem TEXT, sense TEXT, part_of_speech TEXT, structure TEXT, action TEXT, data TEXT, suggested_by_id INTEGER, suggested_date TEXT, approved_by_id INTEGER, approved_date TEXT);
	CREATE TABLE Version (version TEXT);
	INSERT INTO Version VALUES ('3.0.9500');
	INSERT INTO Concepts VALUES (1, 'faith', 'A', 'Noun', 0, 'trust in God', '', NULL, 'o', '', 1);
	INSERT INTO Concepts VALUES (2, 'trust', 'A', 'Noun', 0, 'rely on', '', NULL, 'o', '', 1);
`

const CHANGE_EVENT_MIGRATIONS = ['0007_change_events.sql', '0008_drop_change_workflow_columns.sql']
	.map(file => readFileSync(new URL(`../../../../migrations/ontology/${file}`, import.meta.url), 'utf8'))

// Wraps an in-memory SQLite database in the slice of D1's session API that the Ontology code uses. A seed of
// changes, written with the old workflow columns, goes in before migrations 0007 and 0008 move them to events.
// Like D1, a batch runs as one transaction on one connection.
function create_test_db({ seed = '' }: { seed?: string } = {}): { db: D1DatabaseSession, query: <T>(sql: string) => T[] } {
	const sqlite = new DatabaseSync(':memory:', { enableDoubleQuotedStringLiterals: true })
	sqlite.exec(SCHEMA)
	sqlite.exec(seed)
	for (const migration of CHANGE_EVENT_MIGRATIONS) sqlite.exec(migration)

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
			run: async () => run({ sql, params }),
		}
	}

	function run({ sql, params }: { sql: string, params: SQLInputValue[] }) {
		return { meta: { last_row_id: Number(sqlite.prepare(sql).run(...params).lastInsertRowid) } }
	}

	async function batch(statements: { sql: string, params: SQLInputValue[] }[]) {
		sqlite.exec('BEGIN')
		try {
			const results = statements.map(run)
			sqlite.exec('COMMIT')
			return results
		} catch (error) {
			sqlite.exec('ROLLBACK')
			throw error
		}
	}

	return {
		db: { prepare: (sql: string) => statement({ sql }), batch } as unknown as D1DatabaseSession,
		query: <T>(sql: string) => sqlite.prepare(sql).all() as T[],
	}
}

type ChangeRow = {
	action: string
	suggested_by_id: number | null
	approved_by_id: number | null
	applied_date: string | null
	version: string | null
}

// Each change's workflow, from its events
const CHANGES_SQL = `
	SELECT action,
		(SELECT user_id FROM Change_Events WHERE change_id = Changes.id AND event = 'suggested') AS suggested_by_id,
		(SELECT user_id FROM Change_Events WHERE change_id = Changes.id AND event = 'approved') AS approved_by_id,
		(SELECT date FROM Change_Events WHERE change_id = Changes.id AND event = 'applied') AS applied_date,
		version
	FROM Changes
`
const CONCEPT_STEMS_SQL = "SELECT stem FROM Concepts WHERE part_of_speech = 'Noun' ORDER BY id"

function make_change(overrides: Partial<OntologyChange> = {}): OntologyChange {
	return {
		id: 1,
		concept: { stem: 'love', sense: 'A', part_of_speech: 'Verb' },
		data: {},
		action: 'create',
		suggested_by: null,
		approved_by: null,
		rejected_by: null,
		applied_date: null,
		version: null,
		...overrides,
	}
}

const user: OntologyUser = {
	id: 1,
	email: 'user@example.com',
	name: 'user',
	permissions: {
		has_protected_access: true,
		can_add: false,
		can_update: false,
	},
}

// The slice of App.Locals the change-editing functions read
function create_locals(db: D1DatabaseSession): App.Locals {
	return { db_ontology: db, user } as App.Locals
}

describe('can_approve_change', () => {
	it('returns false for a change that was never suggested (applied directly by an authorized user)', () => {
		const change = make_change({ suggested_by: null, approved_by: { name: 'x', date: new Date() } })
		expect(can_approve_change({ change, permissions: { can_add: true, can_update: true } })).toBe(false)
	})

	it('returns false once a suggestion is already approved', () => {
		const change = make_change({
			suggested_by: { name: 'suggester', date: new Date() },
			approved_by: { name: 'approver', date: new Date() },
		})
		expect(can_approve_change({ change, permissions: { can_add: true, can_update: true } })).toBe(false)
	})

	it('returns false once a suggestion is rejected', () => {
		const change = make_change({
			suggested_by: { name: 'suggester', date: new Date() },
			rejected_by: { name: 'reviewer', date: new Date() },
		})
		expect(can_approve_change({ change, permissions: { can_add: true, can_update: true } })).toBe(false)
	})

	it("requires can_add for a 'create' suggestion", () => {
		const change = make_change({ action: 'create', suggested_by: { name: 'a', date: new Date() } })
		expect(can_approve_change({ change, permissions: { can_add: true, can_update: false } })).toBe(true)
		expect(can_approve_change({ change, permissions: { can_add: false, can_update: true } })).toBe(false)
	})

	it("requires can_update for an 'update' suggestion", () => {
		const change = make_change({ action: 'update', suggested_by: { name: 'a', date: new Date() } })
		expect(can_approve_change({ change, permissions: { can_add: false, can_update: true } })).toBe(true)
		expect(can_approve_change({ change, permissions: { can_add: true, can_update: false } })).toBe(false)
	})
})

describe('count_changes_awaiting_approval', () => {
	const changes = `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date, approved_by_id, approved_date, applied_date) VALUES
		(1, 'peace', 'A', 'Noun', 'create', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL),
		(2, 'faith', 'A', 'Noun', 'update', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL),
		(3, 'trust', 'A', 'Noun', 'update', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL),
		(4, 'faith', 'A', 'Noun', 'update', '{}', 2, '2026-10-01T00:00:00.000Z', 1, '2026-10-02T00:00:00.000Z', NULL),
		(5, 'faith', 'A', 'Noun', 'update', '{}', NULL, NULL, 1, '2026-10-02T00:00:00.000Z', '2026-10-02T00:00:00.000Z')`

	it('counts only the unapproved suggestions the user has permission to approve', async () => {
		const { db } = create_test_db({ seed: changes })

		expect(await count_changes_awaiting_approval({ db, permissions: { can_add: true, can_update: false } })).toBe(1)
		expect(await count_changes_awaiting_approval({ db, permissions: { can_add: false, can_update: true } })).toBe(2)
		expect(await count_changes_awaiting_approval({ db, permissions: { can_add: true, can_update: true } })).toBe(3)
	})

	it("returns null for a user who can't approve any kind of change", async () => {
		const { db } = create_test_db()

		expect(await count_changes_awaiting_approval({ db, permissions: { can_add: false, can_update: false } })).toBeNull()
		expect(await count_changes_awaiting_approval({ db, permissions: undefined })).toBeNull()
	})
})

const create_data: ConceptCreateData = {
	stem: 'peace',
	sense: 'A',
	part_of_speech: 'Noun',
	level: 1,
	gloss: 'a state of calm',
	brief_gloss: '',
	categories: [],
	curated_examples: '',
}

describe('suggest_change', () => {
	it('records a suggestion, and does not apply it, when the user lacks permission', async () => {
		const { db, query } = create_test_db()

		const applied = await suggest_change({ db, action: 'create', data: create_data, user })

		expect(applied).toBe(false)
		expect(query<ChangeRow>(CHANGES_SQL)).toEqual([
			{ action: 'create', suggested_by_id: user.id, approved_by_id: null, applied_date: null, version: null },
		])
		expect(query<{ stem: string }>(CONCEPT_STEMS_SQL).map(({ stem }) => stem)).toEqual(['faith', 'trust'])
	})

	it("stores the suggester's comment as the note on the suggested event, apart from the field changes", async () => {
		const { db, query } = create_test_db()

		await suggest_change({ db, action: 'create', data: create_data, user, comment: '  Needed for "peace on earth" in Luke 2:14 ' })

		expect(query('SELECT event, note FROM Change_Events')).toEqual([{ event: 'suggested', note: 'Needed for "peace on earth" in Luke 2:14' }])
		const change = (await get_change({ db, id: 1 }))!
		expect(change.comment).toBe('Needed for "peace on earth" in Luke 2:14')
		expect(change.data).not.toHaveProperty('comment')
	})

	it('records no comment when it is blank', async () => {
		const { db } = create_test_db()

		await suggest_change({ db, action: 'create', data: create_data, user, comment: '   ' })

		expect((await get_change({ db, id: 1 }))!).not.toHaveProperty('comment')
	})

	it('applies a commented suggestion once approved, leaving the comment out of the concept', async () => {
		const { db, query } = create_test_db()
		await suggest_change({ db, action: 'create', data: create_data, user, comment: 'Needed for Luke 2:14' })
		await approve_change({ db, id: 1, user })

		const { count } = await apply_pending_changes(db)

		expect(count).toBe(1)
		expect(query("SELECT gloss, brief_gloss, curated_examples FROM Concepts WHERE stem = 'peace'")).toEqual([
			{ gloss: 'a state of calm', brief_gloss: '', curated_examples: '' },
		])
	})
})

describe('apply_change_directly', () => {
	it('applies a new concept immediately, in its sorted place, when the user is authorized', async () => {
		const { db, query } = create_test_db()

		const applied = await apply_change_directly({ db, action: 'create', data: create_data, user })

		expect(applied).toBe(true)
		expect(query<{ stem: string }>(CONCEPT_STEMS_SQL).map(({ stem }) => stem)).toEqual(['faith', 'peace', 'trust'])
		expect(query<{ gloss: string }>("SELECT gloss FROM Concepts WHERE stem = 'peace'")).toEqual([{ gloss: 'a state of calm' }])
	})

	it('records who approved the change, when it was applied, and the new version', async () => {
		const { db, query } = create_test_db()

		await apply_change_directly({ db, action: 'create', data: create_data, user })

		const [change] = query<ChangeRow>(CHANGES_SQL)
		expect(change).toMatchObject({ action: 'create', suggested_by_id: null, approved_by_id: user.id, version: '4.6.1' })
		expect(change.applied_date).not.toBeNull()
		expect(query<{ version: string }>('SELECT version FROM Version')).toEqual([{ version: '4.6.1' }])
	})

	it('keeps no comment, since there is no reviewer to read it', async () => {
		const { db } = create_test_db()

		await apply_change_directly({ db, action: 'create', data: create_data, user, comment: 'Needed for Luke 2:14' })

		expect((await get_change({ db, id: 1 }))!).not.toHaveProperty('comment')
	})
})

describe('approve_change', () => {
	const suggestion = `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
		VALUES (1, 'peace', 'A', 'Noun', 'create', '{}', 2, '2026-10-01T00:00:00.000Z')`

	it('records the approving user on the change, leaving it unapplied', async () => {
		const { db, query } = create_test_db({ seed: suggestion })

		const updated = await approve_change({ db, id: 1, user })

		expect(updated.approved_by?.id).toBe(user.id)
		expect(updated.applied_date).toBeNull()
		expect(query<ChangeRow>(CHANGES_SQL)[0]).toMatchObject({ suggested_by_id: 2, approved_by_id: user.id })
	})

	it('keeps the first approver when a change is approved again', async () => {
		const { db } = create_test_db({ seed: suggestion })
		await approve_change({ db, id: 1, user })

		const updated = await approve_change({ db, id: 1, user: { ...user, id: 7 } })

		expect(updated.approved_by?.id).toBe(user.id)
	})
})

describe('get_change', () => {
	it('reads a level recorded as text, before levels were numbers, as a number', async () => {
		const { db } = create_test_db({ seed: `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
			VALUES (1, 'faith', 'A', 'Noun', 'update', '{"level":{"old":"0","value":"2"},"gloss":{"value":"belief"}}', 2, '2026-10-01T00:00:00.000Z')` })

		const change = await get_change({ db, id: 1 })

		expect(change?.data).toEqual({ level: { old: 0, value: 2 }, gloss: { value: 'belief' } })
	})
})

describe('reject_change', () => {
	const suggestion = `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
		VALUES (1, 'faith', 'A', 'Noun', 'update', '{"gloss":{"old":"trust in God","value":"belief"}}', 2, '2026-10-01T00:00:00.000Z')`
	const reviewer = { ...user, id: 3 }

	it("records who rejected the suggestion and why, as the rejected event's note", async () => {
		const { db, query } = create_test_db({ seed: suggestion })

		const rejected = await reject_change({ db, id: 1, user: reviewer, reason: '  "Belief" is already the gloss of believe-A.  ' })

		expect(rejected).toMatchObject({ rejected_by: { id: reviewer.id }, rejection_reason: '"Belief" is already the gloss of believe-A.', approved_by: null, applied_date: null })
		expect(query("SELECT user_id, note FROM Change_Events WHERE event = 'rejected'")).toEqual([{ user_id: reviewer.id, note: '"Belief" is already the gloss of believe-A.' }])
		expect(query('SELECT status FROM Changes')).toEqual([{ status: 'rejected' }])
	})

	it('records no reason when it is blank', async () => {
		const { db } = create_test_db({ seed: suggestion })

		const rejected = await reject_change({ db, id: 1, user: reviewer, reason: '  ' })

		expect(rejected.rejected_by).toMatchObject({ id: reviewer.id })
		expect(rejected).not.toHaveProperty('rejection_reason')
	})

	it('takes the suggestion out of the pending changes, so it is never applied', async () => {
		const { db, query } = create_test_db({ seed: suggestion })

		await reject_change({ db, id: 1, user: reviewer })

		expect(await get_pending_changes_for_concept({ db, concept_key: { stem: 'faith', sense: 'A', part_of_speech: 'Noun' } })).toEqual([])
		expect(await count_changes_awaiting_approval({ db, permissions: { can_add: true, can_update: true } })).toBe(0)
		expect((await apply_pending_changes(db)).count).toBe(0)
		expect(query("SELECT gloss FROM Concepts WHERE stem = 'faith'")).toEqual([{ gloss: 'trust in God' }])
	})

	it('leaves an approved change alone', async () => {
		const { db } = create_test_db({ seed: suggestion })
		await approve_change({ db, id: 1, user })

		const change = await reject_change({ db, id: 1, user: reviewer, reason: 'Too late' })

		expect(change).toMatchObject({ approved_by: { id: user.id }, rejected_by: null })
		expect(change).not.toHaveProperty('rejection_reason')
	})

	it('keeps the first rejection when a suggestion is rejected again', async () => {
		const { db } = create_test_db({ seed: suggestion })
		await reject_change({ db, id: 1, user: reviewer, reason: 'First' })

		const change = await reject_change({ db, id: 1, user: { ...user, id: 7 }, reason: 'Second' })

		expect(change).toMatchObject({ rejected_by: { id: reviewer.id }, rejection_reason: 'First' })
	})

	it('leaves a rejected suggestion unchanged when someone tries to edit it', async () => {
		const { db } = create_test_db({ seed: suggestion })
		await reject_change({ db, id: 1, user: reviewer })

		await edit_suggested_change({ db, id: 1, action: 'update', user, comment: 'Please reconsider', data: { stem: 'faith', sense: 'A', part_of_speech: 'Noun', level: '1', gloss: 'confidence', brief_gloss: '', categories: [], curated_examples: '' } })

		const change = await get_change({ db, id: 1 })
		expect(change?.data).toEqual({ gloss: { old: 'trust in God', value: 'belief' } })
		expect(change).not.toHaveProperty('comment')
	})
})

describe('get_all_changes', () => {
	const changes = `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date, approved_by_id, approved_date, applied_date, version) VALUES
		(1, 'faith', 'A', 'Noun', 'update', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL, NULL),
		(2, 'faith', 'A', 'Noun', 'update', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL, NULL),
		(3, 'trust', 'A', 'Noun', 'update', '{}', NULL, NULL, 1, '2026-10-02T00:00:00.000Z', '2026-10-02T00:00:00.000Z', '3.0.9501'),
		(4, 'trust', 'A', 'Noun', 'update', '{}', 2, '2026-10-01T00:00:00.000Z', 1, '2026-10-03T00:00:00.000Z', NULL, NULL)`

	it('lists the changes still open first, then the closed ones, applied or rejected, most recently closed first', async () => {
		const { db } = create_test_db({ seed: changes })
		await reject_change({ db, id: 2, user })

		expect((await get_all_changes(db)).map(({ id }) => id)).toEqual([1, 4, 2, 3])
	})
})

describe('get_pending_changes_for_concept', () => {
	const changes = `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date, approved_by_id, approved_date, applied_date) VALUES
		(1, 'faith', 'A', 'Noun', 'update', '{"gloss":{"old":"trust in God","value":"belief"}}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL),
		(2, 'faith', 'A', 'Noun', 'update', '{"level":{"old":"1","value":"2"}}', NULL, NULL, 1, '2026-10-02T00:00:00.000Z', NULL),
		(3, 'faith', 'A', 'Noun', 'update', '{"level":{"old":"2","value":"1"}}', NULL, NULL, 1, '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z'),
		(4, 'faith', 'B', 'Noun', 'update', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL),
		(5, 'trust', 'A', 'Noun', 'update', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL)`

	it('returns only the unapplied changes to that exact concept, unapproved ones first', async () => {
		const { db } = create_test_db({ seed: changes })

		const pending = await get_pending_changes_for_concept({ db, concept_key: { stem: 'faith', sense: 'A', part_of_speech: 'Noun' } })

		expect(pending.map(({ id }) => id)).toEqual([1, 2])
		expect(pending[0].data).toEqual({ gloss: { old: 'trust in God', value: 'belief' } })
	})

	it('returns nothing for a concept with no pending changes', async () => {
		const { db } = create_test_db({ seed: changes })

		expect(await get_pending_changes_for_concept({ db, concept_key: { stem: 'trust', sense: 'B', part_of_speech: 'Noun' } })).toEqual([])
	})
})

describe('can_edit_change', () => {
	const suggestion = make_change({ suggested_by: { id: 2, name: 'suggester', date: new Date() } })

	it('lets the suggester edit their own suggestion', () => {
		expect(can_edit_change({ change: suggestion, user: { ...user, id: 2 } })).toBe(true)
	})

	it('lets anyone who could approve the suggestion edit it', () => {
		expect(can_edit_change({ change: suggestion, user: { ...user, permissions: { ...user.permissions, can_add: true } } })).toBe(true)
	})

	it('refuses anyone else', () => {
		expect(can_edit_change({ change: suggestion, user })).toBe(false)
	})

	it('refuses once the suggestion is approved, even for the suggester', () => {
		const change = { ...suggestion, approved_by: { name: 'approver', date: new Date() } }
		expect(can_edit_change({ change, user: { ...user, id: 2 } })).toBe(false)
	})

	it('refuses once the suggestion is rejected, even for the suggester', () => {
		const change = { ...suggestion, rejected_by: { name: 'reviewer', date: new Date() } }
		expect(can_edit_change({ change, user: { ...user, id: 2 } })).toBe(false)
	})

	it('refuses a change that was never suggested', () => {
		expect(can_edit_change({ change: make_change(), user: { ...user, permissions: { ...user.permissions, can_add: true } } })).toBe(false)
	})
})

describe('get_and_validate_change', () => {
	const changes = `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date, approved_by_id, approved_date) VALUES
		(1, 'peace', 'A', 'Noun', 'create', '{}', 1, '2026-10-01T00:00:00.000Z', NULL, NULL),
		(2, 'peace', 'A', 'Noun', 'create', '{}', 1, '2026-10-01T00:00:00.000Z', 3, '2026-10-02T00:00:00.000Z'),
		(3, 'peace', 'A', 'Noun', 'create', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL)`

	it("returns the user's own unapproved suggestion", async () => {
		const { db } = create_test_db({ seed: changes })

		expect(await get_and_validate_change({ id: 1, action: 'create', locals: create_locals(db) })).toMatchObject({ id: 1 })
	})

	it.each([
		{ reason: 'an id that is not an integer', id: 1.5, action: 'create', status: 400 },
		{ reason: 'a change that does not exist', id: 99, action: 'create', status: 404 },
		{ reason: 'the wrong action', id: 1, action: 'update', status: 400 },
		{ reason: 'an approved change', id: 2, action: 'create', status: 409 },
		{ reason: "someone else's suggestion", id: 3, action: 'create', status: 403 },
	] as const)('fails with $status for $reason', async ({ id, action, status }) => {
		const { db } = create_test_db({ seed: changes })

		await expect(get_and_validate_change({ id, action, locals: create_locals(db) })).rejects.toMatchObject({ status })
	})

	it('fails with 409 for a rejected suggestion, even its own suggester', async () => {
		const { db } = create_test_db({ seed: changes })
		await reject_change({ db, id: 1, user: { ...user, id: 3 } })

		await expect(get_and_validate_change({ id: 1, action: 'create', locals: create_locals(db) })).rejects.toMatchObject({ status: 409 })
	})
})

describe('get_change_from_url', () => {
	const suggestion = `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
		VALUES (1, 'peace', 'A', 'Noun', 'create', '{}', 1, '2026-10-01T00:00:00.000Z')`

	it("returns null when there's no 'change' parameter", async () => {
		const { db } = create_test_db()

		expect(await get_change_from_url({ searchParams: new URLSearchParams(), action: 'create', locals: create_locals(db) })).toBeNull()
	})

	it("returns the editable change the 'change' parameter names", async () => {
		const { db } = create_test_db({ seed: suggestion })

		const change = await get_change_from_url({ searchParams: new URLSearchParams('change=1'), action: 'create', locals: create_locals(db) })

		expect(change).toMatchObject({ id: 1 })
	})

	it("fails with 400 for a 'change' parameter that is not a number", async () => {
		const { db } = create_test_db()

		await expect(get_change_from_url({ searchParams: new URLSearchParams('change=abc'), action: 'create', locals: create_locals(db) }))
			.rejects.toMatchObject({ status: 400 })
	})
})

describe('edit_suggested_change', () => {
	it('rewrites a suggested update in place, re-diffed against the current concept', async () => {
		const { db, query } = create_test_db({ seed: `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
			VALUES (1, 'faith', 'A', 'Noun', 'update', '{"gloss":{"old":"stale","value":"belief"}}', 2, '2026-10-01T00:00:00.000Z')` })
		const current = (await get_concept_for_update({ db, concept_key: { stem: 'faith', sense: 'A', part_of_speech: 'Noun' } }))!

		const applied = await edit_suggested_change({ db, user, id: 1, action: 'update', data: { ...current, level: 2 } })

		expect(applied).toBe(false)
		const change = await get_change({ db, id: 1 })
		expect(change).toMatchObject({ data: { level: { old: 1, value: 2 } }, suggested_by: { id: 2 }, approved_by: null })
		expect(query<{ count: number }>('SELECT COUNT(*) AS count FROM Changes')).toEqual([{ count: 1 }])
	})

	it('moves a suggested create to its edited concept key', async () => {
		const { db } = create_test_db({ seed: `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
			VALUES (1, 'peace', 'A', 'Noun', 'create', '{}', 2, '2026-10-01T00:00:00.000Z')` })

		await edit_suggested_change({ db, user, id: 1, action: 'create', data: { ...create_data, stem: 'calm' } })

		expect(await get_change({ db, id: 1 })).toMatchObject({
			concept: { stem: 'calm', sense: 'A', part_of_speech: 'Noun' },
			data: { gloss: { value: 'a state of calm' } },
		})
	})

	it('leaves an approved change alone', async () => {
		const { db, query } = create_test_db({ seed: `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date, approved_by_id, approved_date)
			VALUES (1, 'peace', 'A', 'Noun', 'create', '{}', 2, '2026-10-01T00:00:00.000Z', 1, '2026-10-02T00:00:00.000Z')` })

		await edit_suggested_change({ db, user, id: 1, action: 'create', data: create_data })

		expect((await get_change({ db, id: 1 }))!.data).toEqual({})
		expect(query("SELECT * FROM Change_Events WHERE event = 'edited'")).toEqual([])
	})

	it('records who edited the suggestion, each time', async () => {
		const { db, query } = create_test_db({ seed: `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
			VALUES (1, 'peace', 'A', 'Noun', 'create', '{}', 2, '2026-10-01T00:00:00.000Z')` })

		await edit_suggested_change({ db, user, id: 1, action: 'create', data: create_data })
		await edit_suggested_change({ db, user: { ...user, id: 7 }, id: 1, action: 'create', data: create_data })

		expect(query("SELECT change_id, user_id FROM Change_Events WHERE event = 'edited' ORDER BY id")).toEqual([
			{ change_id: 1, user_id: user.id },
			{ change_id: 1, user_id: 7 },
		])
	})

	it('replaces the comment', async () => {
		const { db } = create_test_db()
		await suggest_change({ db, action: 'create', data: create_data, user, comment: 'Needed for Luke 2:14' })

		await edit_suggested_change({ db, user, id: 1, action: 'create', data: create_data, comment: 'Also covers Isaiah 9:6' })

		expect((await get_change({ db, id: 1 }))!.comment).toBe('Also covers Isaiah 9:6')
	})

	it('clears the comment when it is left blank', async () => {
		const { db } = create_test_db()
		await suggest_change({ db, action: 'create', data: create_data, user, comment: 'Needed for Luke 2:14' })

		await edit_suggested_change({ db, user, id: 1, action: 'create', data: create_data, comment: '' })

		expect((await get_change({ db, id: 1 }))!).not.toHaveProperty('comment')
	})

	it('leaves the comment on an approved change alone', async () => {
		const { db } = create_test_db()
		await suggest_change({ db, action: 'create', data: create_data, user, comment: 'Needed for Luke 2:14' })
		await approve_change({ db, id: 1, user })

		await edit_suggested_change({ db, user, id: 1, action: 'create', data: create_data, comment: 'Also covers Isaiah 9:6' })

		expect((await get_change({ db, id: 1 }))!.comment).toBe('Needed for Luke 2:14')
	})
})

describe('get_version_applied_date', () => {
	const applied_change = `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, approved_by_id, approved_date, applied_date, version)
		VALUES (1, 'peace', 'A', 'Noun', 'create', '{}', 1, '2026-10-02T00:00:00.000Z', '2026-10-02T00:05:00.000Z', '3.0.9501')`

	it('is when the version was applied', async () => {
		const { db } = create_test_db({ seed: applied_change })

		expect(await get_version_applied_date({ db, version: '3.0.9501' })).toEqual(new Date('2026-10-02T00:05:00.000Z'))
	})

	it('is null for a version no change was applied in', async () => {
		const { db } = create_test_db({ seed: applied_change })

		expect(await get_version_applied_date({ db, version: '3.0.9502' })).toBeNull()
	})
})

describe('migrations 0007 and 0008', () => {
	type EventRow = { change_id: number, event: string, user_id: number | null, date: string }
	const EVENTS_SQL = 'SELECT change_id, event, user_id, date FROM Change_Events ORDER BY id'

	it("turn each change's workflow columns into events, oldest first, and a status", () => {
		const { query } = create_test_db({ seed: `INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date, approved_by_id, approved_date, applied_date) VALUES
			(1, 'peace', 'A', 'Noun', 'create', '{}', 2, '2026-10-01T00:00:00.000Z', NULL, NULL, NULL),
			(2, 'faith', 'A', 'Noun', 'update', '{}', 2, '2026-10-01T01:00:00.000Z', 1, '2026-10-02T00:00:00.000Z', NULL),
			(3, 'trust', 'A', 'Noun', 'update', '{}', NULL, NULL, 1, '2026-10-03T00:00:00.000Z', '2026-10-03T00:00:01.000Z')` })

		expect(query<EventRow>(EVENTS_SQL)).toEqual([
			{ change_id: 1, event: 'suggested', user_id: 2, date: '2026-10-01T00:00:00.000Z' },
			{ change_id: 2, event: 'suggested', user_id: 2, date: '2026-10-01T01:00:00.000Z' },
			{ change_id: 2, event: 'approved', user_id: 1, date: '2026-10-02T00:00:00.000Z' },
			{ change_id: 3, event: 'approved', user_id: 1, date: '2026-10-03T00:00:00.000Z' },
			{ change_id: 3, event: 'applied', user_id: null, date: '2026-10-03T00:00:01.000Z' },
		])
		expect(query('SELECT id, status FROM Changes ORDER BY id')).toEqual([
			{ id: 1, status: 'suggested' },
			{ id: 2, status: 'approved' },
			{ id: 3, status: 'applied' },
		])
	})

	it('catch up on steps the old code recorded between them', () => {
		const sqlite = new DatabaseSync(':memory:')
		sqlite.exec(SCHEMA)
		sqlite.exec(`INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
			VALUES (1, 'peace', 'A', 'Noun', 'create', '{}', 2, '2026-10-01T00:00:00.000Z')`)
		const [migration_0007, migration_0008] = CHANGE_EVENT_MIGRATIONS
		sqlite.exec(migration_0007)

		// Until the new code deploys, the old code still writes only the old columns
		sqlite.exec("UPDATE Changes SET approved_by_id = 1, approved_date = '2026-10-02T00:00:00.000Z' WHERE id = 1")
		sqlite.exec(`INSERT INTO Changes (id, concept_stem, concept_sense, concept_part_of_speech, action, data, suggested_by_id, suggested_date)
			VALUES (2, 'faith', 'A', 'Noun', 'update', '{}', 3, '2026-10-03T00:00:00.000Z')`)
		sqlite.exec(migration_0008)

		expect(sqlite.prepare(EVENTS_SQL).all()).toEqual([
			{ change_id: 1, event: 'suggested', user_id: 2, date: '2026-10-01T00:00:00.000Z' },
			{ change_id: 1, event: 'approved', user_id: 1, date: '2026-10-02T00:00:00.000Z' },
			{ change_id: 2, event: 'suggested', user_id: 3, date: '2026-10-03T00:00:00.000Z' },
		])
		expect(sqlite.prepare('SELECT id, status FROM Changes ORDER BY id').all()).toEqual([
			{ id: 1, status: 'approved' },
			{ id: 2, status: 'suggested' },
		])
	})

	it('leave Changes without the old workflow columns', () => {
		const { query } = create_test_db()

		expect(query<{ name: string }>('PRAGMA table_info(Changes)').map(({ name }) => name)).toEqual([
			'id', 'concept_stem', 'concept_sense', 'concept_part_of_speech', 'action', 'data', 'version', 'status',
		])
	})
})

describe('without_review_notes', () => {
	it('leaves out the comment and the reason for a rejection, and keeps everything else', () => {
		const change = make_change({ data: { gloss: { value: 'a state of calm' } }, rejected_by: { name: 'reviewer', date: new Date() } })

		expect(without_review_notes({ ...change, comment: 'Needed for Luke 2:14', rejection_reason: 'Peace-A already says this' })).toEqual(change)
	})
})
