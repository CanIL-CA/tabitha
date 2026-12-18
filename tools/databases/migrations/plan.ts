import { basename } from 'path'
import { parse_dated_name } from '@tabitha/domain/patterns'
import { TARGET_PROJECTS, type TargetProject } from '@tabitha/domain/target'
import { latest_dated_file, resolve_dated_file } from './resolve_dated_file'
import { TARGETS_SCHEMA_VERSION } from './targets/schema'
import { is_schema_version, read_schema_version } from './schema_version'

// One task per target-language project (docs/decisions/0012-per-project-targets-databases.md), each
// independently plannable/rebuildable/deployable. Sources isn't built here: its live D1 databases are
// the source of truth (docs/decisions/0030-sources-d1-source-of-truth.md).
export type TaskId = `Targets_${TargetProject}`

export type PlannedTask = {
	id: TaskId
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
	// Each target-language project is its own independent task: one project's migration never
	// requires any other project (including English) to be present or unchanged. A project with no
	// raw file staged yet (e.g. mid-onboarding) simply has nothing to build, rather than failing
	// every other project's migration too.
	const tasks = await Promise.all(TARGET_PROJECTS.map(project => plan_rebuild_task({ project, run })))

	return { run, tasks }
}

async function plan_rebuild_task({ project, run }: {
	project: TargetProject
	run: string
}): Promise<PlannedTask> {
	const id: TaskId = `Targets_${project}`
	const input = await resolve_dated_file({ dir: 'raw', prefix: project, run, ext: 'tbta.sqlite' })
	const all_inputs = input ? [input] : []
	// A raw input's resolved path carries the run it was actually staged under (see staging's
	// content-hash dedup): from an earlier run, staging found it unchanged and skipped restaging it.
	const changed_inputs = all_inputs.filter(path => parse_dated_name(basename(path))?.run === run)

	// The prior run's output to copy forward from, never this run's: a resumed run may already have
	// a partially-written output on disk.
	const latest_name = latest_dated_file({ dir: 'raw', family: id, ext: 'tabitha.sqlite', except_run: run })
	const latest_output_file = latest_name ? `raw/${latest_name}` : undefined
	const latest_schema_version = latest_output_file ? read_schema_version(latest_output_file) : undefined
	// An output of another schema version, or with none, can't be built on, since copying it forward
	// keeps its old tables, so the task rebuilds from every input as though there were no prior output.
	const outdated = latest_output_file !== undefined && !is_schema_version({ version: latest_schema_version, schema: TARGETS_SCHEMA_VERSION })
	const previous_output_file = outdated ? undefined : latest_output_file
	// No input means no raw file has ever been staged for this project -- distinct from "no prior
	// output exists", which without this check would otherwise read as "do a full build" with
	// nothing to build from.
	const changed = input !== undefined && (changed_inputs.length > 0 || !previous_output_file)

	const output_file = changed ? `raw/${id}_${run}.tabitha.sqlite` : latest_output_file!

	return {
		id,
		changed,
		reason: describe_reason(),
		migrate_args: !changed ? [] : previous_output_file ? changed_inputs : all_inputs,
		new_inputs: changed_inputs,
		output_file,
		previous_output_file,
	}

	function describe_reason(): string {
		if (!input) return 'no raw input has ever been staged for this task'
		if (!changed) return `no inputs changed since ${previous_output_file}`
		if (previous_output_file) return `${changed_inputs.length}/${all_inputs.length} input(s) changed`
		if (outdated) return `${latest_output_file} has version ${latest_schema_version ?? 'none'}, not schema ${TARGETS_SCHEMA_VERSION} -- full build`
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
