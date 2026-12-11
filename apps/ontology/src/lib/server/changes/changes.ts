import type { D1DatabaseSession, D1PreparedStatement } from '@cloudflare/workers-types'
import { error } from '@sveltejs/kit'
import { create_concept, get_concept_for_update, update_concept } from './concepts'
import { get_version } from '#lib/server/ontology.js'
import { default_categories } from '#lib/lookups.js'
import { create_change_fields, diff_change_fields } from '#lib/changes/changes.js'
import type { DbOntologyChange } from '#lib/server/types.js'
import type { ConceptKey, PartOfSpeech } from '@tabitha/types'
import type {
	OntologyChange,
	OntologyChangeAction,
	OntologyChangeDataFields,
	ConceptCreateData, ConceptUpdateData,
	ApplyPendingResult,
	WorkflowInfo,
} from '#lib/types.js'
import { get_user_names, type OntologyPermissions, type OntologyUser } from '@tabitha/auth'

// Each change with who suggested, approved or rejected it, the suggester's comment, the reason for a rejection, and when
// it was applied, taken from its events.
// The columns are listed, not Changes.*, so the query reads the same before and after the old workflow columns are dropped.
const CHANGE_ROWS = `
	SELECT
		Changes.id, concept_stem, concept_sense, concept_part_of_speech, data, action, version, status,
		suggested.user_id AS suggested_by_id, suggested.date AS suggested_date, suggested.note AS comment,
		approved.user_id AS approved_by_id, approved.date AS approved_date,
		rejected.user_id AS rejected_by_id, rejected.date AS rejected_date, rejected.note AS rejection_reason,
		applied.date AS applied_date
	FROM Changes
	LEFT JOIN Change_Events AS suggested ON suggested.change_id = Changes.id AND suggested.event = 'suggested'
	LEFT JOIN Change_Events AS approved ON approved.change_id = Changes.id AND approved.event = 'approved'
	LEFT JOIN Change_Events AS rejected ON rejected.change_id = Changes.id AND rejected.event = 'rejected'
	LEFT JOIN Change_Events AS applied ON applied.change_id = Changes.id AND applied.event = 'applied'
`

// Pending: still waiting to be approved or applied
const PENDING_STATUSES = `('suggested', 'approved')`

export async function get_all_changes(db: D1DatabaseSession): Promise<OntologyChange[]> {
	const sql = `
		SELECT *
		FROM (${CHANGE_ROWS})
		ORDER BY COALESCE(applied_date, rejected_date) DESC NULLS FIRST, approved_date DESC NULLS FIRST, suggested_date DESC
	`
	const { results } = await db.prepare(sql).all<DbOntologyChange>()
	return results.map(transform)
}

export async function get_pending_changes(db: D1DatabaseSession): Promise<OntologyChange[]> {
	const sql = `
		SELECT *
		FROM (${CHANGE_ROWS})
		WHERE status IN ${PENDING_STATUSES}
		ORDER BY approved_date DESC NULLS FIRST, suggested_date DESC
	`
	const { results } = await db.prepare(sql).all<DbOntologyChange>()
	return results.map(transform)
}

export async function get_pending_changes_for_concept({ db, concept_key }: { db: D1DatabaseSession, concept_key: ConceptKey }): Promise<OntologyChange[]> {
	const sql = `
		SELECT *
		FROM (${CHANGE_ROWS})
		WHERE status IN ${PENDING_STATUSES} AND concept_stem = ? AND concept_sense = ? AND concept_part_of_speech = ?
		ORDER BY approved_date DESC NULLS FIRST, suggested_date DESC
	`
	const { stem, sense, part_of_speech } = concept_key
	const { results } = await db.prepare(sql).bind(stem, sense, part_of_speech).all<DbOntologyChange>()
	return results.map(transform)
}

export async function get_version_applied_date({ db, version }: { db: D1DatabaseSession, version: string }): Promise<Date | null> {
	const sql = `
		SELECT Change_Events.date AS applied_date
		FROM Changes
		JOIN Change_Events ON Change_Events.change_id = Changes.id AND Change_Events.event = 'applied'
		WHERE Changes.version = ?
		LIMIT 1
	`
	const result = await db.prepare(sql).bind(version).first<{ applied_date: string }>()
	return result ? new Date(result.applied_date) : null
}

type GetChangeOptions = {
	readonly db: D1DatabaseSession
	readonly id: number
}

export async function get_change({ db, id }: GetChangeOptions): Promise<OntologyChange | null> {
	const db_change = await db.prepare(`SELECT * FROM (${CHANGE_ROWS}) WHERE id = ?`).bind(id).first<DbOntologyChange>()
	return db_change ? transform(db_change) : null
}

type ChangeSubmission = {
	readonly db: D1DatabaseSession
	readonly action: OntologyChangeAction
	readonly data: ConceptUpdateData
	readonly user: OntologyUser
	// only kept for a suggestion: a change applied directly has no reviewer to read it
	readonly comment?: string
}

// A blank comment or reason is stored as none
export function trim_note(note?: string): string | null {
	return note?.trim() || null
}

async function prepare_change_data({ db, action, data }: Pick<ChangeSubmission, 'db' | 'action' | 'data'>) {
	const { stem, sense, part_of_speech } = data
	const change_data = action === 'create'
		? create_change_fields(data)
		: diff_change_fields({ change_data: data, current_data: (await get_concept_for_update({ db, concept_key: data }))! })
	return { stem, sense, part_of_speech, change_data }
}

// Records an edit as an unapproved, unapplied suggestion, for an authorized user to review later.
export async function suggest_change({ db, action, data, user, comment }: ChangeSubmission): Promise<boolean> {
	const { stem, sense, part_of_speech, change_data } = await prepare_change_data({ db, action, data })

	await db.batch(record_change_statements({ db, stem, sense, part_of_speech, change_data, action, status: 'suggested', user_id: user.id!, date: new Date().toISOString(), note: trim_note(comment) }))
	return false
}

// Applies the change immediately using the diff already in hand -- no re-fetch -- for an
// authorized user.
export async function apply_change_directly({ db, action, data, user }: ChangeSubmission): Promise<boolean> {
	const { stem, sense, part_of_speech, change_data } = await prepare_change_data({ db, action, data })

	const approved_date = new Date().toISOString()
	const [insert_result] = await db.batch(record_change_statements({ db, stem, sense, part_of_speech, change_data, action, status: 'approved', user_id: user.id!, date: approved_date }))

	const change: OntologyChange = {
		id: insert_result.meta.last_row_id,
		concept: { stem, sense, part_of_speech },
		data: change_data,
		action,
		suggested_by: null,
		approved_by: { id: user.id!, name: '', date: new Date(approved_date) },
		rejected_by: null,
		applied_date: null,
		version: null,
	}

	const version = await get_next_version(db)
	const applied = await apply_one_change({ db, change, version, applied_date: new Date().toISOString() })

	if (applied.applied_date) {
		await set_version({ db, version })
	}

	return !!applied.applied_date
}

type RecordChangeOptions = ConceptKey & {
	readonly db: D1DatabaseSession
	readonly change_data: OntologyChangeDataFields
	readonly action: OntologyChangeAction
	// a suggestion waits for approval; an authorized user's own change starts out approved
	readonly status: 'suggested' | 'approved'
	readonly user_id: number
	readonly date: string
	readonly note?: string | null
}

// A new change and its first event, run together in one batch: the event's change is the row just inserted.
function record_change_statements({ db, stem, sense, part_of_speech, change_data, action, status, user_id, date, note = null }: RecordChangeOptions): D1PreparedStatement[] {
	const insert_change = `
		INSERT INTO Changes (concept_stem, concept_sense, concept_part_of_speech, data, action, status)
		VALUES (?, ?, ?, ?, ?, ?)
	`
	const insert_event = `
		INSERT INTO Change_Events (change_id, event, user_id, date, note)
		VALUES (last_insert_rowid(), ?, ?, ?, ?)
	`
	return [
		db.prepare(insert_change).bind(stem, sense, part_of_speech, JSON.stringify(change_data), action, status),
		db.prepare(insert_event).bind(status, user_id, date, note),
	]
}

type CanApproveChangeOptions = {
	readonly change: OntologyChange
	readonly permissions: Pick<OntologyPermissions, 'can_add' | 'can_update'>
}

// Whoever can approve a suggestion can also reject it instead
export function can_approve_change({ change, permissions }: CanApproveChangeOptions): boolean {
	if (!is_open_suggestion(change)) {
		return false
	}
	return change.action === 'create' ? permissions.can_add : permissions.can_update
}

type CountChangesAwaitingApprovalOptions = {
	readonly db: D1DatabaseSession
	readonly permissions: CanApproveChangeOptions['permissions'] | undefined
}

// How many suggestions this user could approve right now, or null when they can't approve any kind of change.
export async function count_changes_awaiting_approval({ db, permissions }: CountChangesAwaitingApprovalOptions): Promise<number | null> {
	if (!permissions?.can_add && !permissions?.can_update) return null

	const sql = `
		SELECT *
		FROM (${CHANGE_ROWS})
		WHERE status = 'suggested'
	`
	const { results } = await db.prepare(sql).all<DbOntologyChange>()
	return results.map(transform).filter(change => can_approve_change({ change, permissions })).length
}

// A suggestion nobody has approved or rejected yet
export function is_open_suggestion(change: OntologyChange): boolean {
	return !!change.suggested_by && !change.approved_by && !change.rejected_by
}

type CanEditChangeOptions = {
	readonly change: OntologyChange
	readonly user: Pick<OntologyUser, 'id' | 'permissions'>
}

// A suggestion stays editable until it's approved or rejected, by whoever suggested it or anyone who could approve it.
export function can_edit_change({ change, user }: CanEditChangeOptions): boolean {
	if (!is_open_suggestion(change)) {
		return false
	}
	return change.suggested_by?.id === user.id || can_approve_change({ change, permissions: user.permissions })
}

type GetChangeFromUrlOptions = {
	readonly searchParams: URLSearchParams
	readonly action: OntologyChangeAction
	readonly locals: App.Locals
}

export async function get_change_from_url({ searchParams, action, locals }: GetChangeFromUrlOptions): Promise<OntologyChange | null> {
	const change_param = searchParams.get('change')
	if (!change_param) return null

	const id = Number(change_param)
	return get_and_validate_change({ id, action, locals })
}

type GetAndValidateChangeOptions = {
	readonly id: number
	readonly action: OntologyChangeAction
	readonly locals: App.Locals
}

// Throws an HTTP error explaining why the change can't be edited by this user as this action; otherwise
// returns it, now known to exist.
export async function get_and_validate_change({ id, action, locals }: GetAndValidateChangeOptions): Promise<OntologyChange> {
	if (!Number.isInteger(id)) {
		throw error(400, `Invalid 'change' id '${id}'.`)
	}

	const change = await get_change({ db: locals.db_ontology, id })
	if (!change) {
		throw error(404, 'Change not found.')
	}
	if (change.action !== action) {
		throw error(400, `Change ${change.id} is not a suggested ${action}.`)
	}
	if (change.approved_by) {
		throw error(409, `Change ${change.id} has already been approved and can no longer be edited.`)
	}
	if (change.rejected_by) {
		throw error(409, `Change ${change.id} has been rejected and can no longer be edited.`)
	}
	if (!can_edit_change({ change, user: locals.user! })) {
		throw error(403, `You don't have permission to edit change ${change.id}.`)
	}
	return change
}

type EditSuggestedChangeOptions = Pick<ChangeSubmission, 'db' | 'action' | 'data' | 'user' | 'comment'> & {
	readonly id: number
}

// Rewrites a still-unapproved suggestion and its comment in place, re-diffing it against the concept's current
// data, and records who edited it. It stays a suggestion awaiting approval, so it's never applied here.
export async function edit_suggested_change({ db, action, data, user, comment, id }: EditSuggestedChangeOptions): Promise<boolean> {
	const { stem, sense, part_of_speech, change_data } = await prepare_change_data({ db, action, data })

	// The events go first: all three check the change is still a suggestion, and the update doesn't change that
	const record_edit = `
		INSERT INTO Change_Events (change_id, event, user_id, date)
		SELECT id, 'edited', ?, ?
		FROM Changes
		WHERE id = ? AND status = 'suggested'
	`
	// The comment stays on the suggestion, so whoever edits it rewrites the suggester's note there
	const update_comment = `
		UPDATE Change_Events
		SET note = ?
		WHERE event = 'suggested' AND change_id = (SELECT id FROM Changes WHERE id = ? AND status = 'suggested')
	`
	const update = `
		UPDATE Changes
		SET concept_stem = ?, concept_sense = ?, concept_part_of_speech = ?, data = ?
		WHERE id = ? AND status = 'suggested'
	`
	await db.batch([
		db.prepare(record_edit).bind(user.id!, new Date().toISOString(), id),
		db.prepare(update_comment).bind(trim_note(comment), id),
		db.prepare(update).bind(stem, sense, part_of_speech, JSON.stringify(change_data), id),
	])
	return false
}

type ApproveChangeOptions = {
	readonly db: D1DatabaseSession
	readonly id: number
	readonly user: OntologyUser
}

// Approves a suggested change so the existing apply-pending machinery will pick it up.
// Only a suggestion can be approved, so approving one again keeps the first approver.
export async function approve_change({ db, id, user }: ApproveChangeOptions): Promise<OntologyChange> {
	// The event goes first, while the change is still a suggestion
	const record_approval = `
		INSERT INTO Change_Events (change_id, event, user_id, date)
		SELECT id, 'approved', ?, ?
		FROM Changes
		WHERE id = ? AND status = 'suggested'
	`
	const update = `
		UPDATE Changes
		SET status = 'approved'
		WHERE id = ? AND status = 'suggested'
	`
	await db.batch([
		db.prepare(record_approval).bind(user.id!, new Date().toISOString(), id),
		db.prepare(update).bind(id),
	])

	return (await get_change({ db, id }))!
}

type RejectChangeOptions = ApproveChangeOptions & {
	readonly reason?: string
}

// Closes a suggestion without applying it. Only a suggestion can be rejected, so rejecting one again, or one approved
// meanwhile, changes nothing.
export async function reject_change({ db, id, user, reason }: RejectChangeOptions): Promise<OntologyChange> {
	// The event goes first, while the change is still a suggestion
	const record_rejection = `
		INSERT INTO Change_Events (change_id, event, user_id, date, note)
		SELECT id, 'rejected', ?, ?, ?
		FROM Changes
		WHERE id = ? AND status = 'suggested'
	`
	const update = `
		UPDATE Changes
		SET status = 'rejected'
		WHERE id = ? AND status = 'suggested'
	`
	await db.batch([
		db.prepare(record_rejection).bind(user.id!, new Date().toISOString(), trim_note(reason), id),
		db.prepare(update).bind(id),
	])

	return (await get_change({ db, id }))!
}

// The suggester's comment and a reviewer's reason for rejecting are notes between the two, so pages and APIs anyone can
// see leave them out.
export function without_review_notes(change: OntologyChange): OntologyChange {
	const public_change = { ...change }
	delete public_change.comment
	delete public_change.rejection_reason
	return public_change
}

// Changes recorded while levels were text hold a level like "2", so read every level as a number
// TODO Fix the data in the db then delete this function
function parse_change_data(data: string): OntologyChangeDataFields {
	const { level, ...fields } = JSON.parse(data) as OntologyChangeDataFields
	if (!level) return fields

	const old_level = level.old === undefined ? {} : { old: Number(level.old) }
	return { ...fields, level: { value: Number(level.value), ...old_level } }
}

function transform(db_change: DbOntologyChange): OntologyChange {
	const {
		id,
		concept_stem,
		concept_sense,
		concept_part_of_speech,
		data,
		action,
		comment,
		suggested_by_id,
		suggested_date,
		approved_by_id,
		approved_date,
		rejected_by_id,
		rejected_date,
		rejection_reason,
		applied_date,
		version,
	} = db_change

	return {
		id,
		concept: {
			stem: concept_stem,
			sense: concept_sense,
			part_of_speech: concept_part_of_speech,
		},
		data: parse_change_data(data),
		action,
		...comment ? { comment } : {},
		suggested_by: suggested_by_id && suggested_date ? { id: suggested_by_id, date: new Date(suggested_date), name: '' } : null,
		approved_by: approved_by_id && approved_date ? { id: approved_by_id, date: new Date(approved_date), name: '' } : null,
		rejected_by: rejected_by_id && rejected_date ? { id: rejected_by_id, date: new Date(rejected_date), name: '' } : null,
		...rejection_reason ? { rejection_reason } : {},
		applied_date: applied_date ? new Date(applied_date) : null,
		version,
	}
}

export async function transform_with_users({ changes, locals }: { changes: OntologyChange[], locals: App.Locals }): Promise<OntologyChange[]> {
	const user_names = locals ? await get_user_names(locals) : new Map()

	function apply_username(info: WorkflowInfo | null): WorkflowInfo | null {
		return info ? { id: undefined, name: user_names.get(info.id) ?? '', date: info.date } : null
	}

	return changes.map(change => ({
		...change,
		suggested_by: apply_username(change.suggested_by),
		approved_by: apply_username(change.approved_by),
		rejected_by: apply_username(change.rejected_by),
	}))
}

export async function apply_pending_changes(db: D1DatabaseSession): Promise<ApplyPendingResult> {
	const sql = `
		SELECT *
		FROM (${CHANGE_ROWS})
		WHERE status = 'approved'
	`
	const { results } = await db.prepare(sql).all<DbOntologyChange>()
	const pending_changes = results.map(transform)

	if (!pending_changes.length) {
		return {
			count: 0,
			failed: 0,
			version: await get_version(db),
			changes: [],
			timestamp: new Date(),
		}
	}

	const version = await get_next_version(db)
	const applied_date = new Date().toISOString()

	const changes: OntologyChange[] = []
	for (const change of pending_changes) {
		changes.push(await apply_one_change({ db, change, version, applied_date }))
	}

	const count = changes.filter(change => change.applied_date).length

	if (count) {
		await set_version({ db, version })
	}

	return {
		count,
		failed: changes.length - count,
		version,
		changes,
		timestamp: new Date(applied_date),
	}
}

type ApplyOneChangeOptions = {
	readonly db: D1DatabaseSession
	readonly change: OntologyChange
	readonly version: string
	readonly applied_date: string
}

// On failure, the change stays approved and unapplied, for the /protected/changes review flow to retry.
async function apply_one_change({ db, change, version, applied_date }: ApplyOneChangeOptions): Promise<OntologyChange> {
	try {
		if (change.action === 'create') {
			const fallback_categories = default_categories[change.concept.part_of_speech as PartOfSpeech] || []
			const create_data: ConceptCreateData = {
				...change.concept,
				level: change.data.level?.value ?? 1,
				gloss: change.data.gloss?.value ?? '',
				brief_gloss: change.data.brief_gloss?.value ?? '',
				categories: change.data.categories?.value ?? fallback_categories,
				curated_examples: change.data.curated_examples?.value ?? '',
			}
			await create_concept({ db, data: create_data })
		} else {
			const current_data = (await get_concept_for_update({ db, concept_key: change.concept }))!
			const update_data: ConceptUpdateData = {
				...change.concept,
				level: change.data.level?.value ?? current_data.level,
				gloss: change.data.gloss?.value ?? current_data.gloss,
				brief_gloss: change.data.brief_gloss?.value ?? current_data.brief_gloss,
				categories: change.data.categories?.value ?? current_data.categories,
				curated_examples: change.data.curated_examples?.value ?? current_data.curated_examples,
			}
			await update_concept({ db, data: update_data })
		}

		const update = `
			UPDATE Changes
			SET status = 'applied', version = ?
			WHERE id = ?
		`
		const record_applied = `
			INSERT INTO Change_Events (change_id, event, date)
			VALUES (?, 'applied', ?)
		`
		await db.batch([
			db.prepare(update).bind(version, change.id),
			db.prepare(record_applied).bind(change.id, applied_date),
		])
		return { ...change, applied_date: new Date(applied_date), version }
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : String(err)
		console.error(`Failed to apply change ${change.id}: ${message}`)

		const sql = `
			UPDATE Changes
			SET version = ?
			WHERE id = ?
		`
		await db.prepare(sql).bind('Failed', change.id).run()
		return { ...change, version: 'Failed' }
	}
}

async function set_version({ db, version }: { db: D1DatabaseSession, version: string }) {
	const sql = `
		UPDATE Version
		SET version = ?
	`
	await db.prepare(sql).bind(version).run()
}

async function get_next_version(db: D1DatabaseSession): Promise<string> {
	const current_version = await get_version(db)

	// Any data update only ever bumps the patch version number.
	// See CONTRIBUTING.md for what would bump a major and minor version.

	// e.g. "3.0.9495" -> [3, 0, 9495]
	const [major, minor, patch] = current_version.split('.').map(Number)
	return [major, minor, patch + 1].join('.')
}