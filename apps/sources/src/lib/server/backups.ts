import { env } from 'cloudflare:workers'
import { SOURCE_TEXTS, type SourceText } from '@tabitha/domain'
import { backup_url, parse_backup_filename } from '@tabitha/domain/patterns'
import { get_applied_dates, get_required_ontology_version, get_version } from '#lib/server/changes.js'

export type Backup = {
	type: SourceText
	version: string
	created_at: Date
	size_mb: number
	url: string
}

export type SourceTextBackups = {
	type: SourceText
	current_version: string
	ontology_version: string
	/** Newest first. */
	backups: Backup[]
}

export async function list_backups({ source_db }: Pick<App.Locals, 'source_db'>): Promise<SourceTextBackups[]> {
	return Promise.all(SOURCE_TEXTS.map(async type => {
		const db = source_db(type)
		const database = `Sources_${type}`

		const [{ objects }, applied_dates, current_version, ontology_version] = await Promise.all([
			env.R2_db_backups.list({ prefix: `${database}_` }),
			get_applied_dates(db),
			get_version(db),
			get_required_ontology_version(db),
		])

		const backups = objects.flatMap(({ key, size, uploaded }): Backup[] => {
			const version = parse_backup_filename(key)?.version
			if (!version) return []

			return [{
				type,
				version,
				created_at: applied_dates.get(version) ?? new Date(uploaded),
				size_mb: bytes_to_mb(size),
				url: backup_url({ database, version }),
			}]
		})

		return {
			type,
			current_version,
			ontology_version,
			backups: backups.toSorted((a, b) => b.created_at.getTime() - a.created_at.getTime()),
		}
	}))
}

function bytes_to_mb(bytes: number): number {
	return Math.round(bytes / (1024 * 1024))
}
