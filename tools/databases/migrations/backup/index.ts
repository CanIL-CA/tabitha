import { $ } from 'bun'
import { join } from 'node:path'
import { backup_filename } from '@tabitha/domain/patterns'
import { create_logger } from '../log'
import { BACKUP_DATABASES, FULL_COPIES_BUCKET, full_copy_key, type BackupDatabase } from './databases'
import { select_backup_database, type ListedDatabase } from './select_database'
import { build_public_download } from './public_download'

const log = create_logger('DB Backup')

const listed_databases = await $`wrangler d1 list --json`.quiet().json() as ListedDatabase[]

// One database's failure doesn't cost the others their backup, but the run still fails at the end.
const failed: string[] = []
for (const database of BACKUP_DATABASES) {
	try {
		await back_up(database)
	} catch (error) {
		log.error(`${database.name} wasn't backed up: ${error instanceof Error ? error.message : String(error)}`)
		failed.push(database.name)
	}
}

log.summary()
if (failed.length > 0) {
	throw new Error(`Backup failed for: ${failed.join(', ')}`)
}

async function back_up({ app, binding, name, download_filename, private_tables }: BackupDatabase) {
	// the database production binds (see select_database.ts for why not the newest one)
	const config_text = await Bun.file(join(import.meta.dir, `../../../../apps/${app}/wrangler.jsonc`)).text()
	const d1_name = select_backup_database({ config_text, binding, databases: listed_databases })

	// https://developers.cloudflare.com/workers/wrangler/commands/#d1-export
	const dump_path = `${d1_name}.tabitha.sql`
	await $`wrangler d1 export ${d1_name} --output ${dump_path} --remote`

	log.step(`Creating ${name}'s public download from its dump, without ${private_tables.join(', ')}...`)
	const download_path = `${d1_name}.tabitha.sqlite`
	const version = await build_public_download({ dump_path, download_path, private_tables })
	const backup_name = backup_filename({ database: name, version })

	log.step(`Uploading ${backup_name} to R2...`)
	// Every version is kept: classic TBTA's updater downloads db-backups/Ontology_<version>.tabitha.sqlite
	// by version, and its target upgrade asks for the exact older version a target was built against.
	// content-disposition names a browser download with the file name TBTA opens (the links on the
	// apps' /downloads pages are cross-origin, so this header controls the saved filename).
	await $`wrangler r2 object put db-backups/${backup_name} --file ${download_path} --content-disposition ${`attachment; filename="${download_filename}"`} --remote`

	await upload_full_copy({ dump_path, key: full_copy_key({ database: name, version }) })
}

// Overwritten every night, so it also has the comments and suggestions added since the version came out.
// Gzipped because wrangler can't upload a file over 300 MiB.
async function upload_full_copy({ dump_path, key }: {
	dump_path: string
	key: string
}) {
	log.step(`Uploading ${key} to ${FULL_COPIES_BUCKET}...`)
	const gzip_path = `${dump_path}.gz`
	await Bun.write(gzip_path, Bun.gzipSync(await Bun.file(dump_path).bytes()))
	await $`wrangler r2 object put ${FULL_COPIES_BUCKET}/${key} --file ${gzip_path} --remote`
}
