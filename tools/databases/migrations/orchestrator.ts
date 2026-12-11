import { $, Glob } from 'bun'
import { cp, mkdir, rename } from 'fs/promises'
import { basename, join } from 'path'
import { is_iso_date } from '@tabitha/domain/patterns'
import { ask, ask_yes_no } from './ask'
import { create_logger } from './log'
import { deploy_to_d1 } from './deploy'
import { intake } from './intake'
import { rebuild_examples } from './ontology/examples'
import { read_live_ontology_version, read_ontology_database_name, to_d1_importable } from './ontology/live'
import { complex_rules_differ, import_rules, is_newer_rules_version, read_delivered_rules, read_live_rules, rules_version_label } from './ontology/rules'
import { examples_rebuild_reason, old_inputs_message, plan_migration, type PlannedTask, type TaskFamily, type TaskId } from './plan'
import { latest_dated_file, resolve_dated_file } from './resolve_dated_file'
import { run_sqlite3_for_d1 } from './sqlite_for_d1'
import { choose_run, find_taken_runs, find_unfinished_runs } from './run'
import { download_ontology_backup, read_ontology_version } from './live_ontology_backup'
import { kanboard_config } from './sources/kanboard_status'
import { load_state, mark_done, clear_state } from './state'
import { generate_sources_complex } from './sources_complex'
import { assert_pinned_release_is_latest, tbta_utils_binary } from './tbta_utils'
import { validate_migration_output, type ValidationConfig } from './validate'

const log = create_logger('Orchestrator')

// A delivered Ontology.sqlite is never staged: tbta_utils gets the live backup matching English, since
// the live Ontology D1 is the source of truth (docs/decisions/0025-ontology-d1-single-source-of-truth.md).
// Only its complex concept insertion rules are used, by import_delivered_rules. Nor is a delivered
// Sources_Complex: each examples rebuild generates its own (generate_sources_complex). Nor is a
// delivered Sample, which only TBTA uses.
const NOT_STAGED = new Set(['Ontology', 'Sources_Complex', 'Sample'])
const USAGE = 'Usage: bun migrate.ts "<directory or zip containing all necessary TBTA dbs>" YYYY-MM-DD'

if (!Bun.which('sqlite3')) {
	throw new Error('sqlite3 is not installed. Please install it and try again.')
}

const can_prompt = !!process.stdin.isTTY

const source_arg = Bun.argv[2] || (can_prompt ? await ask({ question: 'Directory or zip containing all necessary TBTA dbs:' }) : null) // "~/Downloads/TBTA 9-25-25" or "~/Downloads/TBTA 9-25-25.zip"
if (!source_arg) {
	throw new Error(USAGE)
}

const today = new Date().toISOString().slice(0, 10)
const date = Bun.argv[3] || (can_prompt ? await ask({ question: 'Date for this migration run (YYYY-MM-DD):', fallback: today }) : null) || today // 2025-09-25
if (!is_iso_date(date)) {
	throw new Error(`Invalid date "${date}". Expected format YYYY-MM-DD.`)
}

// Before the long steps, and doubles as the check that wrangler can reach Cloudflare to deploy.
const { run, resuming } = choose_run({ date, unfinished: find_unfinished_runs(), taken: await find_taken_runs({ date }) })
if (run !== date && !resuming) {
	log.warn(`${date} already has a migration run, so this one is named ${run} (e.g. Targets_English_${run}).`)
	if (can_prompt && !await ask_yes_no({ question: `Continue as ${run}?` })) process.exit(1)
}

if (!process.env.LOG_LEVEL && can_prompt) {
	const verbose = await ask_yes_no({ question: 'Show verbose output (per-item detail and sample data dumps)?' })
	process.env.LOG_LEVEL = verbose ? 'verbose' : 'normal'
}

const { working_dir: dir_w_tbta_dbs, cleanup: cleanup_intake } = await intake(source_arg)

try {
	let completed_steps = await load_state(run)
	if (completed_steps.size > 0) {
		log.step(`Found an incomplete run ${run} (${completed_steps.size} step(s) already done).`)
		const resume = can_prompt ? await ask_yes_no({ question: 'Resume from where it left off? (No = start this run over)' }) : true
		if (!resume) {
			await clear_state(run)
			completed_steps = new Set()
		}
	}

	if (completed_steps.has('staging')) {
		log.step('Skipping staging (already completed for this run).')
	} else {
		await stage_tbta_files(dir_w_tbta_dbs)
		await mark_done({ run, step: 'staging', completed_steps })
	}

	const delivered_ontology = join(dir_w_tbta_dbs, 'Ontology.sqlite')
	if (await Bun.file(delivered_ontology).exists()) {
		await import_delivered_rules(delivered_ontology)
	}

	// Keyed by family, not task id -- every per-text Sources_<text> task and per-project
	// Targets_<project> task shares its family's validation shape
	// (docs/decisions/0028-per-text-sources-databases.md, docs/decisions/0012-per-project-targets-databases.md).
	const VALIDATIONS: Record<TaskFamily, ValidationConfig> = {
		// The Sources table's own UNIQUE constraint rejects a duplicate reference during the build.
		Sources: {
			row_count_table: 'Sources',
		},
		Targets: {
			// Per-language translation output is expected to only partially cover the canon while
			// in progress, so only unexpected/misspelled book names fail this check, not missing ones.
			book_check: { table: 'Text', book_column: 'book', require_complete: false },
			duplicate_check: { table: 'Text', columns: ['project', 'book', 'chapter', 'verse', 'audience'] },
			row_count_table: 'Text',
		},
	}

	// Checks on top of the family's, for the one task they apply to.
	const TASK_VALIDATIONS: Partial<Record<TaskId, Partial<ValidationConfig>>> = {
		// The source Bible text is expected to be complete, so every canonical book must be present.
		Sources_Bible: { book_check: { table: 'Sources', book_column: 'id_primary', require_complete: true } },
	}

	// Resolves the full dependency graph for this run -- which raw inputs changed, which outputs
	// need rebuilding (and with which inputs), and which can be skipped entirely -- before anything
	// is actually executed.
	const plan = await plan_migration(run)

	const old_inputs = old_inputs_message({ tasks: plan.tasks })
	if (old_inputs) {
		log.warn(old_inputs)
		if (can_prompt && !await ask_yes_no({ question: 'Build them from these exports?' })) {
			log.warn(`Stopped before building. Re-run with the newer export(s) in the delivery, and answer No to resuming ${run} so they get staged.`)
			await cleanup_intake()
			process.exit(1)
		}
	}

	// Sources_Bible reads verse status from Kanboard, so stop now rather than after the long steps if it can't.
	if (plan.tasks.some(task => task.id === 'Sources_Bible' && task.changed)) kanboard_config()

	// Each Sources database records the Ontology version its encodings need (#341): production's,
	// the newest TBTA users can have.
	const family_args: Record<TaskFamily, string[]> = {
		Sources: plan.tasks.some(task => task.family === 'Sources' && task.changed) ? ['--ontology-version', await read_live_ontology_version('production')] : [],
		Targets: [],
	}

	for (const task of plan.tasks) {
		const migrated_step = `${task.id}:migrated` as const
		const dumped_step = `${task.id}:dumped` as const
		const deployed_step = `${task.id}:deployed` as const

		if (!task.changed) {
			log.step(`Skipping ${task.id} migration entirely -- ${task.reason}.`)
			continue
		}

		const dump_file = `snapshots/${basename(task.output_file)}.sql`

		if (completed_steps.has(migrated_step)) {
			log.step(`Skipping ${task.id} migration (already completed for this run).`)
		} else {
			log.step(`Migrating ${task.id} database (${task.reason})...`)
			if (task.previous_output_file) {
				log.step(`Copying forward ${basename(task.previous_output_file)} -> ${basename(task.output_file)}...`)
				await cp(task.previous_output_file, task.output_file)
			}
			await $`bun migrations/${task.family.toLowerCase()}/migrate.ts ${family_args[task.family]} ${task.migrate_args} ${task.output_file}`
			await mark_done({ run, step: migrated_step, completed_steps })
		}

		if (completed_steps.has(dumped_step)) {
			log.step(`Skipping ${task.id} dump (already completed for this run).`)
		} else {
			log.step(`Creating dump of ${task.id} database...`)
			const raw_dump = await run_sqlite3_for_d1([task.output_file, '.dump'])
			await Bun.write(dump_file, to_d1_importable(raw_dump))
			await mark_done({ run, step: dumped_step, completed_steps })
		}

		// Always re-run validation, even on a resumed run -- this is the last gate before a D1 deploy,
		// so it must reflect the actual state of output_file every time, not just the first pass.
		await validate_migration_output({ key: task.id, db_path: task.output_file, run, config: { ...VALIDATIONS[task.family], ...TASK_VALIDATIONS[task.id] } })

		if (completed_steps.has(deployed_step)) {
			log.step(`Skipping ${task.id} D1 deploy (already completed for this run).`)
		} else {
			await deploy_to_d1({ task, dump_file })
			await mark_done({ run, step: deployed_step, completed_steps })
		}
	}

	// A new build of any source text, or new complex concept rules in English, rebuilds the examples in
	// the live Ontology D1, from each text's newest output. Only the Previews copy here: like the new
	// Sources databases, production moves once the branch merges, by running the printed command. The
	// complex concept examples come from a Sources_Complex generated for this run, even when the
	// delivery has no English, so they never lag behind the Bible.
	const examples_reason = examples_rebuild_reason({ tasks: plan.tasks, english_rules_changed: english_rules_changed({ tasks: plan.tasks }) })
	if (examples_reason) {
		log.step(`Rebuilding the Ontology examples (${examples_reason}).`)
		const sources_files = plan.tasks.filter(task => task.family === 'Sources').map(task => task.output_file).filter(Boolean)

		const complex_step = 'Sources_Complex:generated'
		let sources_complex_file = `raw/Sources_Complex_${run}.tabitha.sqlite`
		if (completed_steps.has(complex_step)) {
			log.step('Skipping Sources_Complex generation (already completed for this run).')
		} else {
			sources_complex_file = await generate_sources_complex({ run })
			await mark_done({ run, step: complex_step, completed_steps })
		}

		const examples_step = 'Ontology_examples:preview'
		if (completed_steps.has(examples_step)) {
			log.step('Skipping the Previews Ontology examples rebuild (already completed for this run).')
		} else {
			await rebuild_examples({ target: 'preview', sources_files, sources_complex_file })
			await mark_done({ run, step: examples_step, completed_steps })
		}

		log.warn(`After this branch merges, rebuild production's Ontology examples: bun run examples:rebuild production ${sources_complex_file} ${sources_files.join(' ')}`)
	}


	await clear_state(run)

	log.summary()
	await cleanup_intake()
} catch (error) {
	log.warn(`Kept the working directory for inspection (TBTA.log, tbta_utils output): ${dir_w_tbta_dbs}`)
	throw error
}

// TBTA is still where the shared complex concept insertion rules are edited, so newer ones in a
// delivered Ontology go into the live D1 (#272). Only the Previews copy here; production takes them
// by the printed command, once they check out there. Each copy's own rules version says whether it
// still needs them, so a resumed or repeated run doesn't import twice.
async function import_delivered_rules(ontology_path: string) {
	const delivered = read_delivered_rules({ ontology_path })
	const delivered_label = rules_version_label(delivered.rules_version)
	const production = await read_live_rules({ database_name: await read_ontology_database_name('production') })
	if (!is_newer_rules_version({ delivered: delivered.rules_version, live: production.rules_version })) {
		log.step(`Skipping the complex concept rules import: the delivered rules (version ${delivered_label}) aren't newer than production's (${rules_version_label(production.rules_version)}). If this delivery has new rules, TBTA needs to bump their version before they can be imported.`)
		return
	}

	const preview = await read_live_rules({ database_name: await read_ontology_database_name('preview') })
	if (is_newer_rules_version({ delivered: delivered.rules_version, live: preview.rules_version })) {
		await import_rules({ target: 'preview', ontology_path })
	} else {
		log.step(`Skipping the Previews complex concept rules import (it already has version ${rules_version_label(preview.rules_version)}).`)
	}

	log.warn(`Once the Previews copy checks out, import the complex concept rules (version ${delivered_label}) into production: bun run rules:import production "${source_arg}"`)
}

// Whether this run's English has different complex concept rules from the one staged before it.
// The very first English counts as a change.
function english_rules_changed({ tasks }: { tasks: PlannedTask[] }): boolean {
	const english = tasks.find(task => task.id === 'Targets_English')?.new_inputs[0]
	if (!english) return false

	const previous = latest_dated_file({ dir: 'raw', family: 'English', ext: 'tbta.sqlite', except_run: run })
	if (!previous) return true

	return complex_rules_differ({ language_path: english, previous_language_path: `raw/${previous}` })
}

async function stage_tbta_files(working_dir: string) {
	for await (const file of new Glob('*.new').scan(working_dir)) {
		await rename(`${working_dir}/${file}`, `${working_dir}/${file.replace('.new', '.sqlite')}`)
	}

	await run_tbta_utils(working_dir)

	const sqlite_files = Array.from(new Glob('*.sqlite').scanSync(working_dir))
	log.step(`Staging: ${sqlite_files.join(', ')}`)
	await Promise.all(stage(sqlite_files))

	await stage_win_files(working_dir)

	function stage(db_names: string[]): Promise<void>[] {
		return db_names
			.map(db_name => basename(db_name, '.sqlite')) // e.g., ~/Downloads/2025-09-25/Bible.sqlite => Bible
			.filter(Boolean) // remove empty strings
			.filter(name => !NOT_STAGED.has(name))
			.map(normalize_name)
			.map(stage_one)
	}

	async function stage_one({ name, src, dest }: { name: string, src: string, dest: string }) {
		if (!await is_changed({ name, src })) {
			log.step(`Skipping stage of ${name}: unchanged since last run.`)
			return
		}

		await cp(src, dest)
	}

	function normalize_name(name: string) {
		const src = `${working_dir}/${name}.sqlite`

		return { name, src, dest: `./raw/${name}_${run}.tbta.sqlite` }
	}
}

// True if `src` (a freshly-delivered raw file) differs from the current latest staged
// raw/{name}_*.tbta.sqlite. Treated as changed (the safe default) when there's nothing to compare
// against yet -- which also covers a manifest-listed raw/ file that hasn't been pulled from R2 yet
// (see r2_sync.ts; run "bun run r2:pull -- raw" in tools/databases before migrating).
async function is_changed({ name, src }: {
	name: string
	src: string
}): Promise<boolean> {
	const latest = await resolve_dated_file({ dir: 'raw', prefix: name, run, ext: 'tbta.sqlite', silent: true })
	if (!latest) return true

	return await content_hash(src) !== await content_hash(latest)
}

async function content_hash(path: string): Promise<string> {
	const hasher = new Bun.CryptoHasher('sha256')
	for await (const chunk of Bun.file(path).stream()) {
		hasher.update(chunk)
	}
	return hasher.digest('hex')
}

async function stage_win_files(working_dir: string) {
	const win_dest_dir = join(import.meta.dir, '../data/inflections/win')
	await mkdir(win_dest_dir, { recursive: true })

	const win_files = Array.from(new Glob('*.win.txt').scanSync(working_dir))
	await Promise.all(win_files.map(async file => await cp(`${working_dir}/${file}`, `${win_dest_dir}/${file}`)))
}

// Generates the inflection files from a new English, before staging. Sources_Complex is generated later,
// with the examples it feeds (generate_sources_complex).
async function run_tbta_utils(working_dir: string) {
	const english = `${working_dir}/English.sqlite`
	if (!await Bun.file(english).exists()) {
		log.step('No English.sqlite in this delivery, so the inflection files stay as they are.')
		return
	}
	if (!await is_changed({ name: 'English', src: english })) {
		log.step('Skipping tbta_utils export-lexical-forms -- English unchanged since last run.')
		return
	}

	await assert_pinned_release_is_latest()
	const tbta_utils = await tbta_utils_binary()

	// tbta_utils reads English, Bible and Ontology under those plain names from its working
	// directory. It runs in a subfolder, so its copies (the live Ontology, companions from raw/) never
	// reach staging, which only scans working_dir itself.
	const run_dir = join(working_dir, 'tbta_utils')
	await mkdir(run_dir, { recursive: true })
	await cp(english, `${run_dir}/English.sqlite`)

	const version = read_ontology_version({ db_path: english })
	log.step(`Downloading the live Ontology backup ${version}, which English.sqlite is mapped to...`)
	await download_ontology_backup({ version, dest: `${run_dir}/Ontology.sqlite` })

	await copy_companion('Bible')

	log.step('Running tbta_utils export-lexical-forms...')
	await $`${tbta_utils} export-lexical-forms --language English.sqlite --output-path ${working_dir}`.cwd(run_dir)

	// A delivery only carries what changed, so a companion it lacks comes from the latest staged copy.
	async function copy_companion(name: string) {
		const delivered = `${working_dir}/${name}.sqlite`
		if (await Bun.file(delivered).exists()) {
			await cp(delivered, `${run_dir}/${name}.sqlite`)
			return
		}

		const latest = await resolve_dated_file({ dir: 'raw', prefix: name, run, ext: 'tbta.sqlite', silent: true })
		if (!latest) throw new Error(`tbta_utils needs ${name}.sqlite, and neither the delivery nor raw/ has one (run "bun run r2:pull -- raw").`)

		log.step(`Using ${basename(latest)} as ${name}.sqlite for tbta_utils (not in this delivery).`)
		await cp(latest, `${run_dir}/${name}.sqlite`)
	}
}
