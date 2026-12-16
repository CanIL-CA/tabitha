import { $ } from 'bun'
import { join } from 'node:path'
import { SOURCE_TEXTS } from '@tabitha/domain/source'
import { bound_database_name, execute_file } from './ontology/live'
import { create_logger } from './log'

const log = create_logger('Refresh Previews')

// The bindings whose Previews have their own copy, because their app writes to them.
const COPIED_BINDINGS = {
	ontology: ['DB_Ontology'],
	sources: SOURCE_TEXTS.map(text => `DB_Sources_${text}`),
} as const satisfies Record<string, readonly string[]>

type CopiedApp = keyof typeof COPIED_BINDINGS

type Refresh = {
	production_name: string
	preview_name: string
}

/**
 * Resets an app's Previews databases to production's data, keeping their names and ids so no
 * binding changes: production is exported, every table in the Previews copy is dropped, and the
 * export is loaded in their place. Run it after applying a migration to production, or before
 * testing a write-heavy PR; it discards anything written on Previews since the last refresh.
 */
async function refresh_preview(app: CopiedApp): Promise<void> {
	const config_text = await Bun.file(join(import.meta.dir, `../../../apps/${app}/wrangler.jsonc`)).text()
	const refreshes = plan_refreshes({ config_text, bindings: COPIED_BINDINGS[app] })

	const preview_names = refreshes.map(({ preview_name }) => preview_name).join(', ')
	if (process.stdin.isTTY && !confirm(`Replace every table in ${preview_names} with production's data?`)) {
		log.step('Nothing changed.')
		return
	}

	for (const refresh of refreshes) {
		await replace_with_production(refresh)
	}
}

/** Pairs each binding's Previews copy with production's database, before anything is dropped. */
export function plan_refreshes({ config_text, bindings }: {
	config_text: string
	bindings: readonly string[]
}): Refresh[] {
	return bindings.map(binding => {
		const production_name = bound_database_name({ config_text, binding, target: 'production' })
		const preview_name = bound_database_name({ config_text, binding, target: 'preview' })
		if (production_name === preview_name) {
			throw new Error(`Production and Previews both bind "${production_name}"; refusing to drop its tables.`)
		}
		return { production_name, preview_name }
	})
}

async function replace_with_production({ production_name, preview_name }: Refresh): Promise<void> {
	const work_path = `raw/.refresh-${preview_name}`

	const export_file = `${work_path}.sql`
	log.step(`Exporting ${production_name}...`)
	await $`bun wrangler d1 export ${production_name} --remote --output ${export_file}`

	const tables = await list_tables(preview_name)
	const drop_file = `${work_path}.drop.sql`
	await Bun.write(drop_file, drop_tables_sql(tables))
	log.step(`Dropping ${tables.length} table(s) in ${preview_name}...`)
	await execute_file({ database_name: preview_name, file: drop_file })

	log.step(`Loading ${production_name}'s export into ${preview_name}...`)
	await execute_file({ database_name: preview_name, file: export_file })
}

// D1 keeps its own bookkeeping in _cf_ tables, which can't be dropped.
async function list_tables(database_name: string): Promise<string[]> {
	const query = `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`
	const [result] = await $`bun wrangler d1 execute ${database_name} --remote --json --command ${query}`.quiet().json() as [{ results: { name: string }[] }]
	return result.results.map(row => row.name)
}

export function drop_tables_sql(tables: string[]): string {
	return ['PRAGMA defer_foreign_keys = true;', ...tables.map(table => `DROP TABLE IF EXISTS "${table.replaceAll('"', '""')}";`)].join('\n')
}

export function parse_app(arg: string | undefined): CopiedApp {
	const apps = Object.keys(COPIED_BINDINGS) as CopiedApp[]
	const app = apps.find(candidate => candidate === arg)
	if (!app) throw new Error(`Expected an app of ${apps.join(' or ')}, got "${arg ?? ''}".`)
	return app
}

if (import.meta.main) {
	await refresh_preview(parse_app(Bun.argv[2]))
	log.summary()
}
