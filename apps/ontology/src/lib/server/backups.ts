import { env } from 'cloudflare:workers'
import { backup_url, parse_backup_filename } from '@tabitha/domain/patterns'
import type { D1DatabaseSession, R2Object, R2Objects } from '@cloudflare/workers-types'
import { get_version } from '#lib/server/ontology.js'
import { get_version_applied_date } from '#lib/server/changes/changes.js'

export type Backup = {
	size_mb: number,
	created_at: Date,
	url: string,
	version: string,
}

export async function list_backups(db: D1DatabaseSession) {
	// https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#bucket-method-definitions
	// The bucket also holds the Sources backups, and TBTA's updater installs this list's first entry.
	const { objects }: R2Objects = await env.R2_db_backups.list({ prefix: 'Ontology_' })

	if (!objects) {
		return { backups: [], pending: true }
	}

	const backups = (await Promise.all(objects.map(transform))).toSorted((a, b) => b.created_at.getTime() - a.created_at.getTime())

	const current_version = await get_version(db)
	const most_recent_backup_version = backups[0]?.version
	const pending = current_version !== most_recent_backup_version

	return {
		backups,
		pending,
	}

	async function transform(obj: R2Object): Promise<Backup> {
		// get the created_at date from a change applied in this version
		const version = parse_backup_filename(obj.key)?.version ?? ''
		const applied_date = await get_version_applied_date({ db, version })
		return {
			size_mb: bytes_to_mb(obj.size),
			created_at: applied_date ?? new Date(obj.uploaded),
			url: backup_url({ database: 'Ontology', version }),
			version,
		}
	}

	function bytes_to_mb(bytes: number) {
		return Math.round(bytes / (1024 * 1024))
	}
}
