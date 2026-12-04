import { $, Glob } from 'bun'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse_dated_name, run_name } from '@tabitha/domain/patterns'

/**
 * The run to use for a migration on `date`: its first run that is either unfinished (so it can
 * resume) or not yet taken. A run is taken once anything carries its name -- a D1 database, an R2
 * file in the manifest, or a local raw/ or snapshots/ file -- since those names never get reused.
 */
export function choose_run({ date, unfinished, taken }: {
	date: string
	unfinished: string[]
	taken: string[]
}): { run: string, resuming: boolean } {
	for (let sequence = 1; ; sequence++) {
		const run = run_name({ date, sequence })
		if (unfinished.includes(run)) return { run, resuming: true }
		if (!taken.includes(run)) return { run, resuming: false }
	}
}

/** Every run name on `date` that's already in use somewhere. Throws when D1 can't be listed, since the run couldn't deploy either. */
export async function find_taken_runs({ date }: {
	date: string
}): Promise<string[]> {
	const names = [...await list_d1_database_names(), ...manifest_filenames(), ...local_filenames()]
	return [...new Set(names.map(name => parse_dated_name(name)).filter(parsed => parsed?.date === date).map(parsed => parsed!.run))]
}

/** Runs with saved progress (see state.ts), so an interrupted run can resume. */
export function find_unfinished_runs(): string[] {
	return Array.from(new Glob('.migration-state-*.json').scanSync({ cwd: 'raw', dot: true }))
		.map(file => file.slice('.migration-state-'.length, -'.json'.length))
}

async function list_d1_database_names(): Promise<string[]> {
	const result = await $`bun wrangler d1 list --json`.quiet().nothrow()
	if (result.exitCode !== 0) {
		throw new Error(`Couldn't list D1 databases, so this run couldn't deploy either. Set CLOUDFLARE_API_TOKEN in tools/databases/.env.local (see the SECRETS section of tools/databases/.env), or run \`bun wrangler login\`.\n${result.stderr.toString().trim()}`)
	}
	return (JSON.parse(result.stdout.toString()) as { name: string }[]).map(database => database.name)
}

function manifest_filenames(): string[] {
	const manifest_path = join(import.meta.dir, '../manifest.json')
	if (!existsSync(manifest_path)) return []
	const manifest = JSON.parse(readFileSync(manifest_path, 'utf-8')) as { raw: string[], snapshots: string[] }
	return [...manifest.raw, ...manifest.snapshots]
}

function local_filenames(): string[] {
	return ['raw', 'snapshots'].filter(dir => existsSync(dir)).flatMap(dir => Array.from(new Glob('*').scanSync(dir)))
}
