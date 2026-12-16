import { readdir } from 'node:fs/promises'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { platform } from 'node:os'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parse_dated_name, sort_by_run, strip_jsonc_comments } from '@tabitha/domain/patterns'
import { LOCAL_D1_STATE_DIR, LOCAL_PERSIST_PATH, LOCAL_STATE_DIR } from '@tabitha/vite-config/local-state'
import { resolve_workerd_hashes as resolve_workerd_hashes_impl } from './resolve_workerd_hashes.mjs'

const script_dir = dirname(fileURLToPath(import.meta.url))
const root_dir = resolve(script_dir, '../..')
const snapshots_dir = join(root_dir, 'tools/databases/snapshots')
const manifest_path = join(root_dir, 'tools/databases/manifest.json')
const workerd_hash_cache_path = join(root_dir, 'tools/databases/.d1-workerd-hash-cache.json')
const LISTED_MIGRATIONS_LIMIT = 5

export type D1DatabaseEntry = {
	binding?: string
	database_name: string
	database_id: string
	migrations_dir?: string
}

export type AppConfig = {
	app_dir: string
	wrangler_path: string
}

export const apps_config: Record<string, AppConfig> = {
	ontology: {
		app_dir: join(root_dir, 'apps/ontology'),
		wrangler_path: join(root_dir, 'apps/ontology/wrangler.jsonc'),
	},
	sources: {
		app_dir: join(root_dir, 'apps/sources'),
		wrangler_path: join(root_dir, 'apps/sources/wrangler.jsonc'),
	},
	targets: {
		app_dir: join(root_dir, 'apps/targets'),
		wrangler_path: join(root_dir, 'apps/targets/wrangler.jsonc'),
	},
	survey: {
		app_dir: join(root_dir, 'apps/survey'),
		wrangler_path: join(root_dir, 'apps/survey/wrangler.jsonc'),
	},
}

export function parse_wrangler_jsonc(file_path: string): { d1_databases?: D1DatabaseEntry[] } | null {
	if (!existsSync(file_path)) return null
	const content = readFileSync(file_path, 'utf-8')
	const cleaned = strip_jsonc_comments(content)
	return JSON.parse(cleaned)
}

/**
 * Snapshot files chosen by binding rather than by database name, for a long-lived database whose
 * name never changes (DB_Ontology): moving the pin is how local dev and CI get newer data.
 */
export function read_pinned_snapshots(): Record<string, string> {
	if (!existsSync(manifest_path)) return {}
	const manifest = JSON.parse(readFileSync(manifest_path, 'utf-8')) as { pinned_snapshots?: Record<string, string> }
	return manifest.pinned_snapshots ?? {}
}

// The newest dated snapshot of a database's family (`Sources_Bible_2026-12-01` -> `Sources_Bible`), so
// families that share a first word (Sources_Bible, Sources_GrammarIntroduction) never stand in for each other.
async function find_latest_snapshot(db_name: string): Promise<string | null> {
	if (!existsSync(snapshots_dir)) return null
	const family = parse_dated_name(db_name)?.family
	if (!family) return null
	const entries = await readdir(snapshots_dir)
	const snapshots = entries.filter(file => {
		const parsed = parse_dated_name(file)
		return parsed?.family === family && parsed.extension?.endsWith('.sql')
	})
	const latest = sort_by_run(snapshots).pop()
	return latest ? join(snapshots_dir, latest) : null
}

export function read_workerd_hash_cache(): Record<string, string> {
	if (!existsSync(workerd_hash_cache_path)) return {}
	try {
		return JSON.parse(readFileSync(workerd_hash_cache_path, 'utf-8'))
	} catch {
		return {}
	}
}

export function write_workerd_hash_cache(cache: Record<string, string>) {
	writeFileSync(workerd_hash_cache_path, JSON.stringify(cache, null, '\t') + '\n')
}

// Bun's child_process.spawn can't pipe stdio to the workerd process getPlatformProxy() spawns
// internally on Windows (unresolved upstream: oven-sh/bun#13543), so on win32 this runs the
// implementation via the system `node` binary instead of in-process under Bun -- see ADR 0011.
export async function resolve_workerd_hashes({ config, entries }: {
	config: AppConfig
	entries: D1DatabaseEntry[]
}): Promise<Record<string, string>> {
	const options = { app_dir: config.app_dir, wrangler_path: config.wrangler_path, entries, d1_state_dir: LOCAL_D1_STATE_DIR, persist_path: LOCAL_PERSIST_PATH }
	if (platform() !== 'win32') {
		return resolve_workerd_hashes_impl(options)
	}
	const helper = join(script_dir, 'resolve_workerd_hashes.mjs')
	const input = JSON.stringify(options)
	const output = execFileSync('node', [helper], { input, encoding: 'utf-8' })
	// Because this takes from stdout, it also reads any console logs from node itself.
	// eg. 'Using secrets defined in app\ontology\.env'
	// This separates the actual return data before parsing.
	const json_output = output.split('\n').find(line => line.startsWith('{'))!
	return JSON.parse(json_output)
}

// A database with a `migrations_dir` and no snapshot (DB_Auth) is owned by its D1 migrations
// alone: it's emptied and rebuilt by applying them through wrangler, so that its d1_migrations
// bookkeeping matches production's.
function build_from_migrations({ app_dir, binding, database_files }: {
	app_dir: string
	binding: string
	database_files: string[]
}) {
	for (const file of database_files) {
		for (const path of [file, `${file}-wal`, `${file}-shm`]) {
			if (existsSync(path)) unlinkSync(path)
		}
	}
	apply_pending_migrations({ app_dir, binding })
}

// stdin is closed so wrangler applies without asking. A snapshot exported from production carries
// its d1_migrations table, so only migrations newer than the snapshot run. Wrangler's tables are
// shown only when it fails; db_load prints its own one-line summary instead.
function apply_pending_migrations({ app_dir, binding }: {
	app_dir: string
	binding: string
}) {
	try {
		execFileSync('bun', ['x', 'wrangler', 'd1', 'migrations', 'apply', binding, '--local', '--persist-to', LOCAL_STATE_DIR], { cwd: app_dir, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] })
	} catch (err) {
		const { stdout, stderr } = err as { stdout?: string, stderr?: string }
		if (stdout) process.stdout.write(stdout)
		if (stderr) process.stderr.write(stderr)
		throw new Error(`wrangler d1 migrations apply ${binding} failed (output above)`, { cause: err })
	}
}

// Wrangler applies every .sql file in the folder, in name order.
function list_migration_files({ migrations_dir }: { migrations_dir: string }): string[] {
	if (!existsSync(migrations_dir)) return []
	return readdirSync(migrations_dir).filter(file => file.endsWith('.sql')).sort()
}

function list_applied_migrations({ db_file }: { db_file: string }): Set<string> {
	const has_table = execFileSync('sqlite3', [db_file, "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='d1_migrations';"], { encoding: 'utf-8' }).trim() === '1'
	if (!has_table) return new Set()
	const names = execFileSync('sqlite3', [db_file, 'SELECT name FROM d1_migrations;'], { encoding: 'utf-8' })
	return new Set(names.split('\n').map(name => name.trim()).filter(Boolean))
}

function describe_migrations({ files }: { files: string[] }): string {
	const noun = files.length === 1 ? 'migration' : 'migrations'
	if (files.length > LISTED_MIGRATIONS_LIMIT) return `${files.length} D1 ${noun}`
	return `${files.length} D1 ${noun}: ${files.map(file => file.replace(/\.sql$/, '')).join(', ')}`
}

// Every file Miniflare might open for a database: the hash of its id, the alternate hashes db_load
// mirrors snapshots to (name, binding, name prefix), and the one workerd actually resolved.
function local_database_files({ d1, d1_state_dir, workerd_hash }: {
	d1: D1DatabaseEntry
	d1_state_dir: string
	workerd_hash?: string
}): string[] {
	const keys = [d1.database_id, d1.database_name, d1.binding, d1.database_name.split('_')[0]].filter((key): key is string => Boolean(key))
	const hashes = new Set(keys.map(key => createHash('sha256').update(key).digest('hex')))
	if (workerd_hash) hashes.add(workerd_hash)
	return [...hashes].map(hash => join(d1_state_dir, `${hash}.sqlite`))
}

function import_sqlite_snapshot({ snapshot_file, target_db }: {
	snapshot_file: string
	target_db: string
}) {
	// Clean previous database & journal files if present
	for (const path of [target_db, `${target_db}-wal`, `${target_db}-shm`]) {
		if (existsSync(path)) unlinkSync(path)
	}

	const pragma_header = 'PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY; PRAGMA cache_size = 100000; BEGIN TRANSACTION;\n'
	const pragma_footer = '\nCOMMIT;\n'
	const sql = pragma_header + readFileSync(snapshot_file, 'utf-8') + pragma_footer
	execFileSync('sqlite3', [target_db], {
		input: sql,
		stdio: 'pipe',
		maxBuffer: 1024 * 1024 * 50,
	})
}

export async function load_database(target_app: string = 'all') {
	const apps_to_process = target_app === 'all' ? Object.keys(apps_config) : [target_app]

	console.log(`\n🗄️  [TaBiThA DB Loader] Loading local SQLite/D1 database(s) for: ${apps_to_process.join(', ')}...\n`)

	let success_count = 0
	let total_databases = 0
	// Every app shares one local state folder, so a database two apps bind (DB_Auth) is loaded once
	const loaded_database_ids = new Set<string>()
	const d1_state_dir = LOCAL_D1_STATE_DIR

	for (const app_key of apps_to_process) {
		const config = apps_config[app_key]
		if (!config) {
			console.error(`❌ Unknown app target: "${app_key}". Available: ${Object.keys(apps_config).join(', ')}`)
			process.exit(1)
		}

		const wrangler = parse_wrangler_jsonc(config.wrangler_path)
		if (!wrangler?.d1_databases || wrangler.d1_databases.length === 0) {
			console.warn(`⚠️  No d1_databases found in ${config.wrangler_path}`)
			continue
		}

		mkdirSync(d1_state_dir, { recursive: true })

		// Initialize Miniflare metadata.sqlite if missing
		const metadata_db_path = join(d1_state_dir, 'metadata.sqlite')
		if (!existsSync(metadata_db_path)) {
			execFileSync('sqlite3', [
				metadata_db_path,
				'CREATE TABLE IF NOT EXISTS _cf_ALARM (actor_id TEXT PRIMARY KEY, scheduled_time INTEGER, actor_name TEXT) WITHOUT ROWID;',
			], { stdio: 'ignore' })
		}

		const pinned_snapshots = read_pinned_snapshots()
		const workerd_hash_cache = read_workerd_hash_cache()
		const needs_resolution = wrangler.d1_databases.filter(d1 => {
			const cached = workerd_hash_cache[d1.database_id]
			return !cached || !existsSync(join(d1_state_dir, `${cached}.sqlite`))
		})
		if (needs_resolution.length > 0) {
			console.log(`   🔍 Resolving Miniflare storage file(s) for: ${needs_resolution.map(d => d.binding || d.database_name).join(', ')}...`)
			const resolved = await resolve_workerd_hashes({ config, entries: needs_resolution })
			Object.assign(workerd_hash_cache, resolved)
			write_workerd_hash_cache(workerd_hash_cache)
		}

		for (const d1 of wrangler.d1_databases) {
			const db_name = d1.database_name
			const db_id = d1.database_id
			if (loaded_database_ids.has(db_id)) {
				console.log(`⏭️  "${db_name}" is already loaded, shared with another app.\n`)
				continue
			}
			loaded_database_ids.add(db_id)
			total_databases++
			console.log(`⏳ Loading database "${db_name}" (${db_id}) for ${app_key}...`)

			const pinned_snapshot = d1.binding ? pinned_snapshots[d1.binding] : undefined

			// A dated name (Sources_Bible_2026-12-10) means a migration run built it, so it has a snapshot.
			const has_snapshot = Boolean(pinned_snapshot || parse_dated_name(db_name))

			if (d1.binding && d1.migrations_dir && !has_snapshot) {
				const migrations_dir = join(config.app_dir, d1.migrations_dir)
				console.log(`   🧱 Building from ${describe_migrations({ files: list_migration_files({ migrations_dir }) })}`)
				try {
					build_from_migrations({
						app_dir: config.app_dir,
						binding: d1.binding,
						database_files: local_database_files({ d1, d1_state_dir, workerd_hash: workerd_hash_cache[db_id] }),
					})
					console.log(`   ⚡ Built "${db_name}" from its migrations!\n`)
					success_count++
				} catch (err) {
					console.error(`   ❌ Failed to build "${db_name}":`, err instanceof Error ? err.message : err)
				}
				continue
			}

			let snapshot_file = join(snapshots_dir, pinned_snapshot ?? `${db_name}.tabitha.sqlite.sql`)
			if (!pinned_snapshot && !existsSync(snapshot_file)) {
				const found = await find_latest_snapshot(db_name)
				if (found) snapshot_file = found
			}

			if (!snapshot_file || !existsSync(snapshot_file)) {
				console.error(`❌ Could not find snapshot file for "${db_name}" in ${snapshots_dir}`)
				continue
			}

			const display_snapshot = relative(root_dir, snapshot_file)
			console.log(`   📄 Using snapshot: ${display_snapshot}`)

			const start_time = Date.now()
			try {
				const db_hash = createHash('sha256').update(db_id).digest('hex')
				const target_db = join(d1_state_dir, `${db_hash}.sqlite`)

				import_sqlite_snapshot({ snapshot_file, target_db })

				// Mirror database file to all possible hash formats (id, name, binding, prefix)
				const alternate_keys = [
					db_name,
					d1.binding,
					db_name.split('_')[0],
				].filter((k): k is string => Boolean(k && k !== db_id))

				function copy_database_safely({ src, dest }: {
					src: string
					dest: string
				}) {
					if (src === dest) return
					for (const ext of ['', '-wal', '-shm']) {
						const p = `${dest}${ext}`
						if (existsSync(p)) unlinkSync(p)
					}
					copyFileSync(src, dest)
				}

				for (const key of alternate_keys) {
					const alt_hash = createHash('sha256').update(key).digest('hex')
					const alt_db_path = join(d1_state_dir, `${alt_hash}.sqlite`)
					copy_database_safely({ src: target_db, dest: alt_db_path })
				}

				const workerd_hash = workerd_hash_cache[db_id]
				if (workerd_hash) {
					const workerd_db_path = join(d1_state_dir, `${workerd_hash}.sqlite`)
					copy_database_safely({ src: target_db, dest: workerd_db_path })
				}

				const table_count_str = execFileSync('sqlite3', [target_db, "SELECT count(*) FROM sqlite_master WHERE type='table';"], { encoding: 'utf-8' }).trim()
				const table_count = parseInt(table_count_str, 10) || 0
				if (table_count === 0) {
					throw new Error(`Database "${db_name}" imported with 0 tables: ${target_db}`)
				}

				if (d1.binding && d1.migrations_dir) {
					const applied = list_applied_migrations({ db_file: target_db })
					const pending = list_migration_files({ migrations_dir: join(config.app_dir, d1.migrations_dir) }).filter(file => !applied.has(file))
					console.log(pending.length === 0 ? '   🧱 D1 migrations up to date' : `   🧱 Applying ${describe_migrations({ files: pending })} (newer than the snapshot)`)
					apply_pending_migrations({ app_dir: config.app_dir, binding: d1.binding })

					// The migrations only reach the file workerd opens, so copy it back over the
					// others: a mirror left at the snapshot's schema looks like an outdated load.
					if (workerd_hash) {
						const migrated_db_path = join(d1_state_dir, `${workerd_hash}.sqlite`)
						execFileSync('sqlite3', [migrated_db_path, 'PRAGMA wal_checkpoint(TRUNCATE);'], { stdio: 'ignore' })
						for (const dest of [target_db, ...alternate_keys.map(key => join(d1_state_dir, `${createHash('sha256').update(key).digest('hex')}.sqlite`))]) {
							copy_database_safely({ src: migrated_db_path, dest })
						}
					}
				}

				const duration = ((Date.now() - start_time) / 1000).toFixed(2)
				console.log(`   ⚡ Loaded "${db_name}" (${table_count} tables) in ${duration}s (-> ${db_hash.slice(0, 12)}...sqlite)!\n`)
				success_count++
			} catch (err) {
				console.error(`   ❌ Failed to load "${db_name}":`, err instanceof Error ? err.message : err)
			}
		}
	}

	console.log(`🎉 Finished loading ${success_count}/${total_databases} database(s) into local Wrangler environment.\n`)

	if (success_count < total_databases) {
		console.error(`❌ Failed to load all databases (${success_count}/${total_databases} succeeded).`)
		process.exit(1)
	}
}

if (import.meta.main) {
	const target = process.argv[2] || 'all'
	await load_database(target)
}
