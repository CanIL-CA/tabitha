import type { D1DatabaseSession, D1PreparedStatement } from '@cloudflare/workers-types'
import type { ChangeDiffEncodings, ChangeEncodings, ChangeLogBatch, ChangesUserInfo, SourceChange, SourceChangeBatch, NewSourceChange } from '#lib/types.js'
import type { Reference } from '@tabitha/types'
import { get_user_names } from '@tabitha/auth'

// Each source text has its own database, so the Changes tables carry no `type` column:
// callers supply it so the returned SourceChange can hold a full Reference.

type DbChange = {
	id: number
	batch_id: number
	id_primary: string
	id_secondary: number
	id_tertiary: number
	phase_1_encoding: string
	semantic_encoding: string
	notes: string
	saved_date: string
}

type DbChangeBatch = {
	id: number
	name: string
	comment: string
	base_version: string
	user_id: number
	suggested_date: string | null
	approved_by_id: number | null
	approved_date: string | null
	applied_date: string | null
	version: string | null
}

type DbChangeWithBatch = DbChange & {
	batch_name: DbChangeBatch['name']
	batch_comment: DbChangeBatch['comment']
	batch_base_version: DbChangeBatch['base_version']
	batch_user_id: DbChangeBatch['user_id']
	batch_suggested_date: DbChangeBatch['suggested_date']
	batch_approved_by_id: DbChangeBatch['approved_by_id']
	batch_approved_date: DbChangeBatch['approved_date']
	batch_applied_date: DbChangeBatch['applied_date']
	batch_version: DbChangeBatch['version']
}

const CHANGE_WITH_BATCH_SELECT = `
	SELECT c.*,
		b.name AS batch_name,
		b.comment AS batch_comment,
		b.base_version AS batch_base_version,
		b.user_id AS batch_user_id,
		b.suggested_date AS batch_suggested_date,
		b.approved_by_id AS batch_approved_by_id,
		b.approved_date AS batch_approved_date,
		b.applied_date AS batch_applied_date,
		b.version AS batch_version
	FROM Changes c
	JOIN ChangeBatches b ON b.id = c.batch_id
`

export async function get_change_batches(db: D1DatabaseSession): Promise<SourceChangeBatch[]> {
	const sql = `
		SELECT *
		FROM ChangeBatches
		ORDER BY id DESC
	`

	const { results } = await db.prepare(sql).all<DbChangeBatch>()
	return results.map(to_source_change_batch)
}

/** Every batch, newest first, with the verses its changes touch. */
export async function get_change_log({ db, type }: { db: D1DatabaseSession, type: string }): Promise<ChangeLogBatch[]> {
	const sql = `
		SELECT batch_id, id_primary, id_secondary, id_tertiary
		FROM Changes
		ORDER BY id
	`

	const [batches, { results }] = await Promise.all([
		get_change_batches(db),
		db.prepare(sql).all<Pick<DbChange, 'batch_id' | 'id_primary' | 'id_secondary' | 'id_tertiary'>>(),
	])

	const changes_by_batch = Map.groupBy(results, change => change.batch_id)

	return batches.map(batch => ({
		...batch,
		references: (changes_by_batch.get(batch.id) ?? []).map(({ id_primary, id_secondary, id_tertiary }) => ({ type, id_primary, id_secondary, id_tertiary })),
	}))
}

export async function get_change_batch({ db, batch_id }: { db: D1DatabaseSession, batch_id: number }): Promise<SourceChangeBatch | undefined> {
	const sql = `
		SELECT *
		FROM ChangeBatches
		WHERE id = ?
	`

	const result = await db.prepare(sql).bind(batch_id).first<DbChangeBatch>()
	return result ? to_source_change_batch(result) : undefined
}

export async function get_changes_for_batch({ db, type, batch_id }: { db: D1DatabaseSession, type: string, batch_id: number }): Promise<SourceChange[]> {
	const sql = `
		${CHANGE_WITH_BATCH_SELECT}
		WHERE c.batch_id = ?
		ORDER BY c.id
	`

	const { results } = await db.prepare(sql).bind(batch_id).all<DbChangeWithBatch>()
	return results.map(row => to_source_change({ row, type }))
}

export async function get_changes_for_reference({ db, reference }: { db: D1DatabaseSession, reference: Reference }): Promise<SourceChange[]> {
	const sql = `
		${CHANGE_WITH_BATCH_SELECT}
		WHERE c.id_primary = ? COLLATE NOCASE
			AND c.id_secondary = ?
			AND c.id_tertiary = ?
		ORDER BY c.id
	`

	const { type, id_primary, id_secondary, id_tertiary } = reference
	const { results } = await db.prepare(sql).bind(id_primary, id_secondary, id_tertiary).all<DbChangeWithBatch>()
	return results.map(row => to_source_change({ row, type }))
}

// A change that isn't applied yet sorts after every applied one; ties fall back to id.
const compare_by_applied_order = (a: SourceChange, b: SourceChange): number => {
	const applied_time = ({ batch }: SourceChange) => batch.applied_date?.getTime() ?? Infinity
	return applied_time(a) === applied_time(b) ? a.id - b.id : applied_time(a) - applied_time(b)
}

/**
 * The encodings a batch saved for a verse, with those of the verse's previous Change, if any.
 * "Previous" is the latest applied Change before this one was (or, for an unapplied one, would be) applied,
 * not the one with the next-lower id: changes can be saved long before they're applied.
 */
export async function get_change_diff_encodings({ db, reference, batch_id }: { db: D1DatabaseSession, reference: Reference, batch_id: number }): Promise<ChangeDiffEncodings | undefined> {
	const changes = await get_changes_for_reference({ db, reference })
	const current = changes.find(change => change.batch.id === batch_id)
	if (!current) return undefined

	const previous = changes
		.filter(change => change.batch.applied_date && compare_by_applied_order(change, current) < 0)
		.sort(compare_by_applied_order)
		.at(-1)

	const to_encodings = ({ phase_1_encoding, semantic_encoding }: ChangeEncodings): ChangeEncodings => ({ phase_1_encoding, semantic_encoding })

	return {
		current: to_encodings(current),
		previous: previous ? to_encodings(previous) : null,
	}
}

// For now every save starts its own batch. Both inserts run in one D1 batch, so they commit
// or fail together, and last_insert_rowid() links the change to the batch just created.
export async function save_single_source_change({ db, change }: { db: D1DatabaseSession, change: NewSourceChange }): Promise<SourceChange> {
	const insert_batch_sql = `
		INSERT INTO ChangeBatches (name, comment, base_version, user_id)
		VALUES (?, ?, (SELECT version FROM Version LIMIT 1), ?)
		RETURNING *
	`
	const insert_change_sql = `
		INSERT INTO Changes (batch_id, id_primary, id_secondary, id_tertiary, phase_1_encoding, semantic_encoding, notes, saved_date)
		VALUES (last_insert_rowid(), ?, ?, ?, ?, ?, ?, ?)
		RETURNING *
	`

	const { reference, phase_1_encoding, semantic_encoding, notes, batch_name, batch_comment, user_id } = change
	const saved_date = new Date().toISOString()

	const [batch_result, change_result] = await db.batch([
		db.prepare(insert_batch_sql).bind(batch_name, batch_comment, user_id),
		db.prepare(insert_change_sql).bind(reference.id_primary, reference.id_secondary, reference.id_tertiary, phase_1_encoding, semantic_encoding, notes, saved_date),
	])

	const db_batch = batch_result.results[0] as DbChangeBatch
	const db_change = change_result.results[0] as DbChange

	return {
		id: db_change.id,
		batch: {
			id: db_batch.id,
			name: db_batch.name,
			comment: db_batch.comment,
			base_version: db_batch.base_version,
			user: { id: user_id, name: '' },
			suggested_date: null,
			approved_by: null,
			approved_date: null,
			applied_date: null,
			version: null,
		},
		reference,
		phase_1_encoding: db_change.phase_1_encoding,
		semantic_encoding: db_change.semantic_encoding,
		notes: db_change.notes,
		saved_date: new Date(db_change.saved_date),
	}
}

export async function approve_batch({ db, batch_id, user_id }: { db: D1DatabaseSession, batch_id: number, user_id: number }): Promise<SourceChangeBatch> {
	const sql = `
		UPDATE ChangeBatches
		SET approved_by_id = ?, approved_date = ?
		WHERE id = ? AND approved_date IS NULL
	`
	await db.prepare(sql).bind(user_id, new Date().toISOString(), batch_id).run()

	return (await get_change_batch({ db, batch_id }))!
}

export async function apply_single_change_directly({ db, ontology_db, change }: { db: D1DatabaseSession, ontology_db: D1DatabaseSession, change: NewSourceChange }): Promise<SourceChangeBatch> {
	const ontology_version = await get_ontology_version(ontology_db)
	const saved_change = await save_single_source_change({ db, change })
	const approved_batch = await approve_batch({ db, batch_id: saved_change.batch.id, user_id: change.user_id })
	const applied_batch = await apply_batch({ db, type: change.reference.type, batch: approved_batch })

	if (applied_batch.applied_date && applied_batch.version) {
		await set_version({ db, version: applied_batch.version, ontology_version })
	}

	return applied_batch
}

async function apply_batch({ db, type, batch }: { db: D1DatabaseSession, type: string, batch: SourceChangeBatch }): Promise<SourceChangeBatch> {
	try {
		const changes = await get_changes_for_batch({ db, type, batch_id: batch.id })

		const statements: D1PreparedStatement[] = []

		const change_statement = db.prepare(`
			UPDATE Sources
			SET phase_1_encoding = ?, semantic_encoding = ?, notes = ?, examples_rules_version = NULL
			WHERE id_primary = ? AND id_secondary = ? AND id_tertiary = ?
		`)
		for (const { reference, phase_1_encoding, semantic_encoding, notes } of changes) {
			const { id_primary, id_secondary, id_tertiary } = reference
			statements.push(change_statement.bind(phase_1_encoding, semantic_encoding, notes, id_primary, id_secondary, id_tertiary))
		}

		const version = await get_next_version(db)
		const applied_date = new Date().toISOString()

		const update_batch_statement = db.prepare(`
			UPDATE ChangeBatches
			SET applied_date = ?, version = ?
			WHERE id = ?
		`).bind(applied_date, version, batch.id)

		statements.push(update_batch_statement)

		await db.batch(statements)

		return {
			...batch,
			applied_date: new Date(applied_date),
			version,
		}

	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : String(err)
		console.error(`Failed to apply batch ${batch.id}: ${message}`)

		const sql = `
			UPDATE ChangeBatches
			SET version = ?
			WHERE id = ?
		`
		await db.prepare(sql).bind('Failed', batch.id).run()
		return { ...batch, version: 'Failed' }
	}
}

function to_source_change_batch(batch: DbChangeBatch): SourceChangeBatch {
	const to_user_info = (id: number): ChangesUserInfo => ({ id, name: '' })
	const to_date = (value: string | null): Date | null => value ? new Date(value) : null

	return {
		id: batch.id,
		name: batch.name,
		comment: batch.comment,
		base_version: batch.base_version,
		user: to_user_info(batch.user_id),
		suggested_date: to_date(batch.suggested_date),
		approved_by: batch.approved_by_id === null ? null : to_user_info(batch.approved_by_id),
		approved_date: to_date(batch.approved_date),
		applied_date: to_date(batch.applied_date),
		version: batch.version,
	}
}

function to_source_change({ row, type }: { row: DbChangeWithBatch, type: string }): SourceChange {
	const batch: DbChangeBatch = {
		id: row.batch_id,
		name: row.batch_name,
		comment: row.batch_comment,
		base_version: row.batch_base_version,
		user_id: row.batch_user_id,
		suggested_date: row.batch_suggested_date,
		approved_by_id: row.batch_approved_by_id,
		approved_date: row.batch_approved_date,
		applied_date: row.batch_applied_date,
		version: row.batch_version,
	}

	return {
		id: row.id,
		batch: to_source_change_batch(batch),
		reference: {
			type,
			id_primary: row.id_primary,
			id_secondary: row.id_secondary,
			id_tertiary: row.id_tertiary,
		},
		phase_1_encoding: row.phase_1_encoding,
		semantic_encoding: row.semantic_encoding,
		notes: row.notes,
		saved_date: new Date(row.saved_date),
	}
}

type NameBatchUsersOptions<Batch extends SourceChangeBatch> = {
	batch: Batch
	user_names: Map<number, string>
}

// Swaps each user id for a display name, so ids never reach the browser.
function name_batch_users<Batch extends SourceChangeBatch>({ batch, user_names }: NameBatchUsersOptions<Batch>): Batch {
	const to_named = (info: ChangesUserInfo): ChangesUserInfo => ({ id: undefined, name: user_names.get(info.id!) ?? '' })

	return {
		...batch,
		user: to_named(batch.user),
		approved_by: batch.approved_by ? to_named(batch.approved_by) : null,
	}
}

export async function transform_with_users({ changes, locals }: { changes: SourceChange[], locals: App.Locals }): Promise<SourceChange[]> {
	const user_names = await get_user_names(locals)
	return changes.map(change => ({ ...change, batch: name_batch_users({ batch: change.batch, user_names }) }))
}

export async function transform_batches_with_users<Batch extends SourceChangeBatch>({ batches, locals }: { batches: Batch[], locals: App.Locals }): Promise<Batch[]> {
	const user_names = await get_user_names(locals)
	return batches.map(batch => name_batch_users({ batch, user_names }))
}

export async function get_version(db: D1DatabaseSession): Promise<string> {
	const sql = `
		SELECT version
		FROM Version
	`
	const version = await db.prepare(sql).first<string>('version')
	return version || ''
}

/** When each version still in the change log was applied. A version that came from a migration isn't in it. */
export async function get_applied_dates(db: D1DatabaseSession): Promise<Map<string, Date>> {
	const sql = `
		SELECT version, applied_date
		FROM ChangeBatches
		WHERE applied_date IS NOT NULL
	`
	const { results } = await db.prepare(sql).all<{ version: string, applied_date: string }>()
	return new Map(results.map(({ version, applied_date }) => [version, new Date(applied_date)]))
}

/** The oldest Ontology version the encodings are known to work with. */
export async function get_required_ontology_version(db: D1DatabaseSession): Promise<string> {
	const version = await db.prepare('SELECT ontology_version FROM Version').first<string>('ontology_version')
	return version || ''
}

// The Ontology version the encodings need (#341): the live one when they were last written, a safe
// minimum since the live version only goes up.
async function set_version({ db, version, ontology_version }: { db: D1DatabaseSession, version: string, ontology_version: string }) {
	const sql = `
		UPDATE Version
		SET version = ?, ontology_version = ?
	`
	await db.prepare(sql).bind(version, ontology_version).run()
}

async function get_ontology_version(ontology_db: D1DatabaseSession): Promise<string> {
	const version = await ontology_db.prepare('SELECT version FROM Version').first<string>('version')
	if (!version) throw new Error("Couldn't read the live Ontology's version.")
	return version
}

export async function get_next_version(db: D1DatabaseSession): Promise<string> {
	const current_version = await get_version(db)

	// Any data update only ever bumps the patch version number.
	// See CONTRIBUTING.md for what would bump a major and minor version.

	// e.g. "1.1.5" -> [1, 1, 5]
	const [major, minor, patch] = current_version.split('.').map(Number)
	return [major, minor, patch + 1].join('.')
}
