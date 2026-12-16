/**
 * The naming convention for the nightly backups in R2's public `db-backups` bucket:
 * `<database>_<version>.tabitha.sqlite`, with the version's dots as dashes.
 *
 * - `Ontology_4-6-1.tabitha.sqlite`: database `Ontology`, version `4.6.1`
 * - `Sources_Bible_1-3-0.tabitha.sqlite`: database `Sources_Bible`, version `1.3.0`
 *
 * TBTA builds the Ontology's name itself to fetch an exact version, so the format can't change.
 */
export type BackupName = {
	database: string
	version: string
}

const BACKUPS_ORIGIN = 'https://db-backups.tabitha.bible'

const BACKUP_FILENAME = /^(?<database>.+)_(?<version>\d+(?:-\d+)+)\.tabitha\.sqlite$/

export function backup_filename({ database, version }: BackupName): string {
	return `${database}_${version.replaceAll('.', '-')}.tabitha.sqlite`
}

export function parse_backup_filename(filename: string): BackupName | undefined {
	const groups = BACKUP_FILENAME.exec(filename)?.groups
	if (!groups) return undefined

	return { database: groups.database, version: groups.version.replaceAll('-', '.') }
}

export function backup_url(name: BackupName): string {
	return `${BACKUPS_ORIGIN}/${backup_filename(name)}`
}
