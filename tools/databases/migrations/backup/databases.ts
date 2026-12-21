import { $ } from 'bun'
import { existsSync } from 'node:fs'
import { backup_filename, type BackupName } from '@tabitha/domain/patterns'
import { SOURCE_TEXTS } from '@tabitha/domain/source'
import { create_logger } from '../log'

const log = create_logger('Full Copies')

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

/** The SQL of a complete copy, downloaded once into a hidden file in `raw/`. Needs a Cloudflare login. */
export async function read_full_copy(name: BackupName): Promise<string> {
	const key = full_copy_key(name)
	// Hidden, so `r2:push` never offers to publish it
	const full_copy_path = `raw/.${key}`

	if (!existsSync(full_copy_path)) {
		log.step(`Downloading ${key} from ${FULL_COPIES_BUCKET}...`)
		await $`wrangler r2 object get ${FULL_COPIES_BUCKET}/${key} --file ${full_copy_path} --remote`
	}
	return new TextDecoder().decode(Bun.gunzipSync(await Bun.file(full_copy_path).bytes()))
}

// Every change table here holds suggesters' comments or unapproved edits that the websites keep
// private, and TBTA reads none of them. It doesn't read the Ontology's Complex_Terms either.
export const ONTOLOGY_CHANGE_TABLES: readonly string[] = ['Changes', 'Change_Events', 'How_To_Changes', 'How_To_Change_Events']
const ONTOLOGY_PRIVATE_TABLES = [...ONTOLOGY_CHANGE_TABLES, 'Complex_Terms']
export const SOURCES_CHANGE_TABLES: readonly string[] = ['Changes', 'ChangeBatches']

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
		private_tables: SOURCES_CHANGE_TABLES,
	})),
]
