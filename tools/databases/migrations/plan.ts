import { basename } from 'path'
import { parse_dated_name } from '@tabitha/domain/patterns'
import { SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import { TARGET_PROJECTS, type TargetProject } from '@tabitha/domain/target'
import { latest_dated_file, resolve_dated_file } from './resolve_dated_file'
import { SOURCES_SCHEMA_VERSION } from './sources/schema'
import { TARGETS_SCHEMA_VERSION } from './targets/schema'
import { is_schema_version, read_schema_version } from './schema_version'

// One task per source text (docs/decisions/0028-per-text-sources-databases.md) and per target-language
// project (docs/decisions/0012-per-project-targets-databases.md), each independently
// plannable/rebuildable/deployable -- `family` groups them back for validation config and
// script-directory lookup, since only `id` (not `family`) is granular enough for state tracking.
export type TaskFamily = 'Sources' | 'Targets'
export type TaskId = `Sources_${SourceText}` | `Targets_${TargetProject}`

export type PlannedTask = {
	id: TaskId
	family: TaskFamily
	// Whether this task will do real work this run -- false means every one of its inputs was
	// determined unchanged at staging time, so the prior output is left in place untouched.
	changed: boolean
	reason: string
	// Only the inputs that actually need reprocessing (for a dedup-eligible task with a prior
	// output to copy forward from), or every resolved input otherwise.
	migrate_args: string[]
	// The inputs staged by this run, from a new delivery. Empty for a rebuild of earlier inputs.
	new_inputs: string[]
	output_file: string
	previous_output_file?: string
}

export type MigrationPlan = {
	run: string
	tasks: PlannedTask[]
}

/**
 * Walks the migration pipeline's dependency graph for a given run (see dated_names.ts), resolving every task's
 * actual inputs (fresh vs. carried-forward latest) and deciding whether each needs to run at all,
 * without executing anything. This is the one place "which file to use" is decided -- staging's
 * content-hash dedup already determined per-input freshness (encoded in each resolved file's own
 * run), so planning only needs to read that back, not recompute it.
 */
export async function plan_migration(run: string): Promise<MigrationPlan> {
	// Like the target-language projects below, each source text is its own task, so a text whose raw
	// input didn't change keeps its prior output instead of riding along in another text's rebuild.
	const sources_tasks = await Promise.all(
		SOURCE_TEXTS.map(text => plan_rebuild_task({ id: `Sources_${text}`, family: 'Sources', input_names: [text], schema_version: SOURCES_SCHEMA_VERSION, run, hard_required: [] })),
	)
	// Each target-language project is its own independent task: unlike the old single shared
	// Targets database, one project's migration no longer requires any other project (including
	// English) to be present or unchanged -- that's the isolation the per-project split is for.
	// None are hard-required at plan time; a project with no raw file staged yet (e.g. mid-onboarding)
	// simply has nothing to build, rather than failing every other project's migration too.
	const targets_tasks = await Promise.all(
		TARGET_PROJECTS.map(project => plan_rebuild_task({ id: `Targets_${project}`, family: 'Targets', input_names: [project], schema_version: TARGETS_SCHEMA_VERSION, run, hard_required: [] })),
	)

	return { run, tasks: [...sources_tasks, ...targets_tasks] }
}

async function plan_rebuild_task({ id, family, input_names, schema_version, run, hard_required }: {
	id: TaskId
	family: TaskFamily
	input_names: string[]
	// MAJOR.MINOR of the schema a fresh build writes into the output's Version table
	schema_version: string
	run: string
	hard_required: string[]
}): Promise<PlannedTask> {
	const resolved = await Promise.all(input_names.map(async name => ({ name, path: await resolve_dated_file({ dir: 'raw', prefix: name, run, ext: 'tbta.sqlite' }) })))

	for (const name of hard_required) {
		if (!resolved.find(r => r.name === name)?.path) {
			throw new Error(`${name} database not found for ${id} migration.`)
		}
	}

	const present = resolved.filter((r): r is { name: string, path: string } => Boolean(r.path))
	const buildable = present.some(r => input_names.includes(r.name))
	const all_inputs = present.map(r => r.path)
	// A raw input's resolved path carries the run it was actually staged under (see staging's
	// content-hash dedup): from an earlier run, staging found it unchanged and skipped restaging it.
	const changed_inputs = present.filter(r => parse_dated_name(basename(r.path))?.run === run).map(r => r.path)

	// The prior run's output to copy forward from, never this run's: a resumed run may already have
	// a partially-written output on disk.
	const latest_name = latest_dated_file({ dir: 'raw', family: id, ext: 'tabitha.sqlite', except_run: run })
	const latest_output_file = latest_name ? `raw/${latest_name}` : undefined
	const latest_schema_version = latest_output_file ? read_schema_version(latest_output_file) : undefined
	// An output of another schema version, or with none, can't be built on, since copying it forward
	// keeps its old tables, so the task rebuilds from every input as though there were no prior output.
	const outdated = latest_output_file !== undefined && !is_schema_version({ version: latest_schema_version, schema: schema_version })
	const previous_output_file = outdated ? undefined : latest_output_file
	// !buildable means no raw input has ever been staged for this task -- distinct from
	// "no prior output exists", which without this check would otherwise read as "do a full build"
	// with nothing to build from (relevant once a project can be registered before its first raw
	// file lands, now that each target-language project is independently plannable).
	const changed = buildable && (changed_inputs.length > 0 || !previous_output_file)

	const output_file = changed ? `raw/${id}_${run}.tabitha.sqlite` : latest_output_file!

	return {
		id,
		changed,
		reason: describe_reason(),
		migrate_args: !changed ? [] : previous_output_file ? changed_inputs : all_inputs,
		new_inputs: changed_inputs,
		output_file,
		previous_output_file,
		family,
	}

	function describe_reason(): string {
		if (!buildable) return 'no raw input has ever been staged for this task'
		if (!changed) return `no inputs changed since ${previous_output_file}`
		if (previous_output_file) return `${changed_inputs.length}/${all_inputs.length} input(s) changed`
		if (outdated) return `${latest_output_file} has version ${latest_schema_version ?? 'none'}, not schema ${schema_version} -- full build`
		return 'no prior output exists -- full build'
	}
}

/**
 * Tasks rebuilt with no input from this run's delivery, such as every project after a schema
 * change. That's right when no newer export exists, but an export that never made it into the
 * delivery would silently be skipped, so the operator confirms before the long steps.
 */
export function old_inputs_message({ tasks }: {
	tasks: PlannedTask[]
}): string | undefined {
	const rebuilt = tasks.filter(task => task.changed && task.new_inputs.length === 0)
	if (rebuilt.length === 0) return undefined

	const lines = rebuilt.map(task => `  ${task.id}: from ${task.migrate_args.map(path => basename(path)).join(', ')}`)
	return `No new export in this delivery for ${rebuilt.length} rebuilt database(s), so they're built from earlier runs' exports:\n${lines.join('\n')}\nIf a newer export exists for any of them, stop and add it to the delivery.`
}

export type ExamplesRebuild = {
	reason: string
	warning?: string
}

/**
 * Whether this run rebuilds the Ontology examples, and why. They read every source text, and a
 * Sources_Complex made with the complex concept insertion rules in English.sqlite. English's own rules
 * version is never bumped, so `new_rules` says whether the delivered Ontology, where TBTA publishes
 * the rules, has a newer version than production.
 */
export function examples_rebuild({ tasks, new_rules }: {
	tasks: PlannedTask[]
	new_rules: boolean
}): ExamplesRebuild | undefined {
	const rebuilt_sources = tasks.filter(task => task.family === 'Sources' && task.changed).map(task => task.id)
	if (rebuilt_sources.length > 0) return { reason: `new build of ${rebuilt_sources.join(', ')}` }
	if (!new_rules) return undefined

	const reason = 'newer complex concept insertion rules in the delivered Ontology'
	const english_delivered = Boolean(tasks.find(task => task.id === 'Targets_English')?.new_inputs.length)
	if (english_delivered) return { reason }

	return { reason, warning: "This delivery has no English, so the examples are rebuilt with the previous English's rules, which may not include the new ones." }
}
