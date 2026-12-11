import type { D1DatabaseSession, D1PreparedStatement } from '@cloudflare/workers-types'
import { error } from '@sveltejs/kit'
import { EMPTY_HOW_TO_FIELDS, apply_how_to_data, can_approve_how_to_change, create_how_to_data, delete_how_to_data, diff_how_to_fields, hint_fields, is_open_how_to_suggestion, is_unused_term } from '#lib/how_to/how_to.js'
import { format_concept } from '#lib/format.ts'
import { get_user_names, type OntologyUser } from '@tabitha/auth'
import { concepts_match } from '@tabitha/domain'
import { trim_note } from '#lib/server/changes/changes.js'
import type { HowToChange, HowToChangeAction, HowToChangeData, HowToFields, HowToHint, WorkflowInfo } from '#lib/types.js'
import type { ConceptKey, PartOfSpeech } from '@tabitha/types'

type DbHowToChange = {
	id: number
	how_to_id: number | null
	stem: string
	sense: string
	part_of_speech: PartOfSpeech
	structure: string
	action: HowToChangeAction
	data: string
	comment: string | null
	suggested_by_id: number | null
	suggested_date: string | null
	approved_by_id: number | null
	approved_date: string | null
	rejected_by_id: number | null
	rejected_date: string | null
	rejection_reason: string | null
}

// Each how-to change with who suggested, approved or rejected it, the suggester's comment, and the reason for a
// rejection, taken from its events.
// The columns are listed, not How_To_Changes.*, so the query reads the same before and after the old workflow columns are dropped.
const HOW_TO_CHANGE_ROWS = `
	SELECT
		How_To_Changes.id, how_to_id, stem, sense, part_of_speech, structure, action, data, status,
		suggested.user_id AS suggested_by_id, suggested.date AS suggested_date, suggested.note AS comment,
		approved.user_id AS approved_by_id, approved.date AS approved_date,
		rejected.user_id AS rejected_by_id, rejected.date AS rejected_date, rejected.note AS rejection_reason
	FROM How_To_Changes
	LEFT JOIN How_To_Change_Events AS suggested ON suggested.change_id = How_To_Changes.id AND suggested.event = 'suggested'
	LEFT JOIN How_To_Change_Events AS approved ON approved.change_id = How_To_Changes.id AND approved.event = 'approved'
	LEFT JOIN How_To_Change_Events AS rejected ON rejected.change_id = How_To_Changes.id AND rejected.event = 'rejected'
`

export async function get_how_to_entry({ db, id }: { db: D1DatabaseSession, id: number }): Promise<HowToHint | null> {
	return db.prepare('SELECT * FROM Complex_Terms WHERE id = ?').bind(id).first<HowToHint>()
}

export async function get_how_to_changes(db: D1DatabaseSession): Promise<HowToChange[]> {
	const sql = `
		SELECT *
		FROM (${HOW_TO_CHANGE_ROWS})
		ORDER BY COALESCE(approved_date, rejected_date) DESC NULLS FIRST, suggested_date DESC
	`
	const { results } = await db.prepare(sql).all<DbHowToChange>()
	return results.map(transform)
}

export async function get_pending_how_to_changes_for_entry({ db, how_to_id }: { db: D1DatabaseSession, how_to_id: number }): Promise<HowToChange[]> {
	const sql = `
		SELECT *
		FROM (${HOW_TO_CHANGE_ROWS})
		WHERE how_to_id = ? AND status = 'suggested'
		ORDER BY suggested_date DESC
	`
	const { results } = await db.prepare(sql).bind(how_to_id).all<DbHowToChange>()
	return results.map(transform)
}

// How many suggestions this user could approve right now, or null when they can't approve any
export async function count_how_to_changes_awaiting_approval({ db, can_update }: { db: D1DatabaseSession, can_update: boolean | undefined }): Promise<number | null> {
	if (!can_update) return null

	const sql = "SELECT COUNT(*) AS count FROM How_To_Changes WHERE status = 'suggested'"
	return await db.prepare(sql).first<number>('count') ?? 0
}

type HowToSubmissionOptions = {
	readonly db: D1DatabaseSession
	readonly user: OntologyUser
}

type CreateOptions = HowToSubmissionOptions & {
	readonly fields: HowToFields
	// only kept for a suggestion: a change applied directly has no reviewer to read it
	readonly comment?: string
}

type UpdateOptions = CreateOptions & {
	readonly id: number
}

type DeleteOptions = Pick<CreateOptions, 'db' | 'user' | 'comment'> & {
	readonly id: number
}

// A user who can update concepts applies their own edit straight away; anyone else's waits for approval.
// Returns whether the edit was applied.
export async function submit_how_to_create({ db, user, fields, comment }: CreateOptions): Promise<boolean> {
	if (!is_unused_term(fields) && !await concept_exists({ db, term: fields })) {
		throw error(400, `The Ontology has no concept ${format_concept(fields)}. Leave the sense empty for an unused term.`)
	}
	return record_change({ db, user, action: 'create', how_to_id: null, entry: fields, data: create_how_to_data(fields), comment })
}

export async function submit_how_to_update({ db, user, fields, comment, id }: UpdateOptions): Promise<boolean> {
	const current = await get_existing_fields({ db, id })
	if (!concepts_match({ a: fields, b: current })) {
		throw error(400, "An entry's term, sense and part of speech can't change. Delete it and add a new entry instead.")
	}
	const data = diff_how_to_fields({ submitted: fields, current })
	if (!Object.keys(data).length) {
		throw error(400, "This edit doesn't change anything.")
	}
	return record_change({ db, user, action: 'update', how_to_id: id, entry: current, data, comment })
}

export async function submit_how_to_delete({ db, user, comment, id }: DeleteOptions): Promise<boolean> {
	const current = await get_existing_fields({ db, id })
	return record_change({ db, user, action: 'delete', how_to_id: id, entry: current, data: delete_how_to_data(current), comment })
}

type ApproveOptions = HowToSubmissionOptions & {
	readonly id: number
}

export async function approve_how_to_change({ db, user, id }: ApproveOptions): Promise<HowToChange> {
	const change = await get_how_to_change({ db, id })
	if (!change) {
		throw error(404, 'Change not found.')
	}
	if (!can_approve_how_to_change({ change, can_update: user.permissions.can_update })) {
		throw error(403, 'You must have permission to update concepts in the Ontology to approve how-to changes.')
	}

	// A create's entry is inserted just before, so its id is the last one inserted
	const how_to_id = change.action === 'create' ? 'last_insert_rowid()' : 'how_to_id'
	const approval = db.prepare(`UPDATE How_To_Changes SET status = 'approved', how_to_id = ${how_to_id} WHERE id = ?`).bind(id)
	const record_approval = db.prepare("INSERT INTO How_To_Change_Events (change_id, event, user_id, date) VALUES (?, 'approved', ?, ?)")
		.bind(id, user.id!, new Date().toISOString())
	await db.batch([await apply_statement({ db, change }), approval, record_approval])

	return (await get_how_to_change({ db, id }))!
}

type RejectOptions = ApproveOptions & {
	readonly reason?: string
}

// Closes a suggestion without applying it. A blank reason is stored as none.
export async function reject_how_to_change({ db, user, id, reason }: RejectOptions): Promise<HowToChange> {
	const change = await get_how_to_change({ db, id })
	if (!change) {
		throw error(404, 'Change not found.')
	}
	if (!is_open_how_to_suggestion(change)) {
		throw error(409, `Change ${id} isn't a suggestion waiting for review, so it can't be rejected.`)
	}
	if (!can_approve_how_to_change({ change, can_update: user.permissions.can_update })) {
		throw error(403, 'You must have permission to update concepts in the Ontology to reject how-to changes.')
	}

	// The event goes first, while the change is still a suggestion, so a rejection racing an approval records nothing
	const record_rejection = `
		INSERT INTO How_To_Change_Events (change_id, event, user_id, date, note)
		SELECT id, 'rejected', ?, ?, ?
		FROM How_To_Changes
		WHERE id = ? AND status = 'suggested'
	`
	const update = "UPDATE How_To_Changes SET status = 'rejected' WHERE id = ? AND status = 'suggested'"
	await db.batch([
		db.prepare(record_rejection).bind(user.id!, new Date().toISOString(), trim_note(reason), id),
		db.prepare(update).bind(id),
	])

	return (await get_how_to_change({ db, id }))!
}

export async function transform_how_to_changes_with_users({ changes, locals }: { changes: HowToChange[], locals: App.Locals }): Promise<HowToChange[]> {
	const user_names = await get_user_names(locals)

	function apply_username(info: WorkflowInfo | null): WorkflowInfo | null {
		return info ? { id: undefined, name: user_names.get(info.id!) ?? '', date: info.date } : null
	}

	return changes.map(change => ({
		...change,
		suggested_by: apply_username(change.suggested_by),
		approved_by: apply_username(change.approved_by),
		rejected_by: apply_username(change.rejected_by),
	}))
}

type RecordChangeOptions = Pick<CreateOptions, 'db' | 'user' | 'comment'> & {
	readonly action: HowToChangeAction
	readonly how_to_id: number | null
	readonly entry: HowToFields
	readonly data: HowToChangeData
}

async function record_change({ db, user, action, how_to_id, entry, data, comment }: RecordChangeOptions): Promise<boolean> {
	const is_suggestion = !user.permissions.can_update
	const change_values = { db, entry, action, data, user_id: user.id!, date: new Date().toISOString() }

	if (is_suggestion) {
		await db.batch(insert_change_statements({ ...change_values, how_to_id, status: 'suggested', note: trim_note(comment) }))
		return false
	}

	const apply = await apply_statement({ db, change: { how_to_id, action, data } })
	// A create's entry is inserted just before its change, so its id is the last one inserted
	const record = insert_change_statements({ ...change_values, how_to_id: action === 'create' ? 'last inserted' : how_to_id, status: 'approved' })
	await db.batch([apply, ...record])
	return true
}

type InsertChangeOptions = Pick<RecordChangeOptions, 'db' | 'entry' | 'action' | 'data'> & {
	readonly how_to_id: number | null | 'last inserted'
	// a suggestion waits for approval; an approved change was applied in the same batch
	readonly status: 'suggested' | 'approved'
	readonly user_id: number
	readonly date: string
	readonly note?: string | null
}

// A new change and its first event: the event's change is the row inserted just before it
function insert_change_statements({ db, how_to_id, entry, action, data, status, user_id, date, note = null }: InsertChangeOptions): D1PreparedStatement[] {
	const how_to_id_sql = how_to_id === 'last inserted' ? 'last_insert_rowid()' : '?'
	const how_to_id_values = how_to_id === 'last inserted' ? [] : [how_to_id]
	const insert_change = `
		INSERT INTO How_To_Changes (how_to_id, stem, sense, part_of_speech, structure, action, data, status)
		VALUES (${how_to_id_sql}, ?, ?, ?, ?, ?, ?, ?)
	`
	const insert_event = `
		INSERT INTO How_To_Change_Events (change_id, event, user_id, date, note)
		VALUES (last_insert_rowid(), ?, ?, ?, ?)
	`
	return [
		db.prepare(insert_change).bind(...how_to_id_values, entry.stem, entry.sense, entry.part_of_speech, entry.structure, action, JSON.stringify(data), status),
		db.prepare(insert_event).bind(status, user_id, date, note),
	]
}

// The statement that makes a change to Complex_Terms
async function apply_statement({ db, change }: { db: D1DatabaseSession, change: Pick<HowToChange, 'how_to_id' | 'action' | 'data'> }): Promise<D1PreparedStatement> {
	if (change.action === 'create') {
		const { stem, sense, part_of_speech, structure, pairing, explication, notes } = apply_how_to_data({ current: EMPTY_HOW_TO_FIELDS, data: change.data })
		const sql = `
			INSERT INTO Complex_Terms (stem, sense, part_of_speech, structure, pairing, explication, notes)
			VALUES (?, ?, ?, ?, ?, ?, ?)
		`
		return db.prepare(sql).bind(stem, sense, part_of_speech, structure, pairing, explication, notes)
	}

	const current = await get_existing_fields({ db, id: change.how_to_id! })

	if (change.action === 'delete') {
		return db.prepare('DELETE FROM Complex_Terms WHERE id = ?').bind(change.how_to_id)
	}

	const { structure, pairing, explication, notes } = apply_how_to_data({ current, data: change.data })
	const sql = `
		UPDATE Complex_Terms
		SET structure = ?, pairing = ?, explication = ?, notes = ?
		WHERE id = ?
	`
	return db.prepare(sql).bind(structure, pairing, explication, notes, change.how_to_id)
}

// The NOCASE comparison lets the lookup use the stem index; the plain one keeps the match case-sensitive, like the rest of the app
async function concept_exists({ db, term }: { db: D1DatabaseSession, term: ConceptKey }): Promise<boolean> {
	const sql = `
		SELECT 1
		FROM Concepts
		WHERE stem = ? COLLATE NOCASE AND stem = ? AND sense = ? AND part_of_speech = ?
	`
	return !!await db.prepare(sql).bind(term.stem, term.stem, term.sense, term.part_of_speech).first()
}

async function get_existing_fields({ db, id }: { db: D1DatabaseSession, id: number }): Promise<HowToFields> {
	const entry = await get_how_to_entry({ db, id })
	if (!entry) {
		throw error(409, `How-to entry ${id} no longer exists.`)
	}
	return hint_fields(entry)
}

async function get_how_to_change({ db, id }: { db: D1DatabaseSession, id: number }): Promise<HowToChange | null> {
	const db_change = await db.prepare(`SELECT * FROM (${HOW_TO_CHANGE_ROWS}) WHERE id = ?`).bind(id).first<DbHowToChange>()
	return db_change ? transform(db_change) : null
}

function transform(db_change: DbHowToChange): HowToChange {
	const { id, how_to_id, stem, sense, part_of_speech, structure, action, data, comment, suggested_by_id, suggested_date, approved_by_id, approved_date, rejected_by_id, rejected_date, rejection_reason } = db_change
	return {
		id,
		how_to_id,
		entry: { stem, sense, part_of_speech, structure },
		action,
		data: JSON.parse(data) as HowToChangeData,
		...comment ? { comment } : {},
		suggested_by: suggested_by_id && suggested_date ? { id: suggested_by_id, date: new Date(suggested_date), name: '' } : null,
		approved_by: approved_by_id && approved_date ? { id: approved_by_id, date: new Date(approved_date), name: '' } : null,
		rejected_by: rejected_by_id && rejected_date ? { id: rejected_by_id, date: new Date(rejected_date), name: '' } : null,
		...rejection_reason ? { rejection_reason } : {},
	}
}
