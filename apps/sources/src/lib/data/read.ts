import type { D1DatabaseSession, D1Result } from '@cloudflare/workers-types'
import type { DbSource } from '#lib/types.js'
import type { Reference, PrimaryId, SecondaryId, TertiaryId } from '@tabitha/types'

// Each source text has its own database, so no query here filters on `type`.

export async function get_primary_ids(db: D1DatabaseSession): Promise<PrimaryId[]> {
	const sql = `
		SELECT DISTINCT id_primary
		FROM Sources
	`

	const { results }: D1Result<PrimaryId> = await db.prepare(sql).all()
	return results
}

export async function get_secondary_ids({ db, id_primary }: { db: D1DatabaseSession, id_primary: string }): Promise<SecondaryId[]> {
	const sql = `
		SELECT DISTINCT id_secondary
		FROM Sources
		WHERE id_primary = ? COLLATE NOCASE
	`

	const { results }: D1Result<SecondaryId> = await db.prepare(sql).bind(id_primary).all()
	return results
}

export async function get_tertiary_ids({ db, id_primary, id_secondary }: { db: D1DatabaseSession, id_primary: string, id_secondary: number }): Promise<TertiaryId[]> {
	const sql = `
		SELECT DISTINCT id_tertiary
		FROM Sources
		WHERE id_primary = ? COLLATE NOCASE
			AND id_secondary = ?
	`

	const { results }: D1Result<TertiaryId> = await db.prepare(sql).bind(id_primary, id_secondary).all()
	return results
}

export async function get_source_data({ db, id_primary, id_secondary, id_tertiary }: Omit<Reference, 'type'> & { db: D1DatabaseSession }): Promise<DbSource | null> {
	const sql = `
		SELECT type, id_primary, id_secondary, id_tertiary,
			phase_1_encoding, semantic_encoding, status, notes
		FROM Sources
		WHERE id_primary = ? COLLATE NOCASE
			AND id_secondary = ?
			AND id_tertiary = ?
	`

	const result: DbSource | null = await db.prepare(sql).bind(id_primary, id_secondary, id_tertiary).first()
	return result
}
