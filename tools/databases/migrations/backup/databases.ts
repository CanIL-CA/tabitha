import { backup_filename, type BackupName } from '@tabitha/domain/patterns'
import { SOURCE_TEXTS } from '@tabitha/domain/source'

export type BackupDatabase = {
	/** The app whose wrangler.jsonc binds it. */
	readonly app: string
	readonly binding: string
	/** Names the backup: `<name>_<version>.tabitha.sqlite`. */
	readonly name: string
	/** What a browser saves the download as: the file name TBTA opens. */
	readonly download_filename: string
	/** Left out of the public download. */
	readonly private_tables: readonly string[]
}

/** The private R2 bucket for complete copies, with every table. The public downloads go to `db-backups`. */
export const FULL_COPIES_BUCKET = 'db-backups-private'

/** A complete copy's key in `FULL_COPIES_BUCKET`: a gzipped SQL dump, named like the download of the same version. */
export function full_copy_key(name: BackupName): string {
	return `${backup_filename(name)}.sql.gz`
}

// Every change table here holds suggesters' comments or unapproved edits that the websites keep
// private, and TBTA reads none of them. It doesn't read the Ontology's Complex_Terms either.
export const ONTOLOGY_CHANGE_TABLES: readonly string[] = ['Changes', 'Change_Events', 'How_To_Changes', 'How_To_Change_Events']
const ONTOLOGY_PRIVATE_TABLES = [...ONTOLOGY_CHANGE_TABLES, 'Complex_Terms']
const SOURCES_PRIVATE_TABLES = ['Changes', 'ChangeBatches']

/** The production databases the nightly backup exports, in order. */
export const BACKUP_DATABASES: readonly BackupDatabase[] = [
	{
		app: 'ontology',
		binding: 'DB_Ontology',
		name: 'Ontology',
		download_filename: 'Ontology.sqlite',
		private_tables: ONTOLOGY_PRIVATE_TABLES,
	},
	...SOURCE_TEXTS.map(text => ({
		app: 'sources',
		binding: `DB_Sources_${text}`,
		name: `Sources_${text}`,
		download_filename: `${text}.sqlite`,
		private_tables: SOURCES_PRIVATE_TABLES,
	})),
]
