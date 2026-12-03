import { Glob } from 'bun'
import { SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import { TARGET_PROJECTS, type TargetProject } from '@tabitha/domain/target'
import { resolve_dated_file } from './resolve_dated_file'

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
	output_file: string
	previous_output_file?: string
}

export type MigrationPlan = {
	date: string
	tasks: PlannedTask[]
}

// Every source text's database carries the Features table built from TBTA's Sample export, so a new
// Sample rebuilds every text, though Sample alone never makes a text buildable.
const SOURCES_COMPANIONS = ['Sample']

/**
 * Walks the migration pipeline's dependency graph for a given run date, resolving every task's
 * actual inputs (fresh vs. carried-forward latest) and deciding whether each needs to run at all,
 * without executing anything. This is the one place "which file to use" is decided -- staging's
 * content-hash dedup already determined per-input freshness (encoded in each resolved file's own
 * date), so planning only needs to read that back, not recompute it.
 */
export async function plan_migration(date: string): Promise<MigrationPlan> {
	// Like the target-language projects below, each source text is its own task, so a text whose raw
	// input didn't change keeps its prior output instead of riding along in another text's rebuild.
	const sources_tasks = await Promise.all(
		SOURCE_TEXTS.map(text => plan_rebuild_task({ id: `Sources_${text}`, family: 'Sources', input_names: [text], companion_names: SOURCES_COMPANIONS, date, hard_required: [] })),
	)
	// Each target-language project is its own independent task: unlike the old single shared
	// Targets database, one project's migration no longer requires any other project (including
	// English) to be present or unchanged -- that's the isolation the per-project split is for.
	// None are hard-required at plan time; a project with no raw file staged yet (e.g. mid-onboarding)
	// simply has nothing to build, rather than failing every other project's migration too.
	const targets_tasks = await Promise.all(
		TARGET_PROJECTS.map(project => plan_rebuild_task({ id: `Targets_${project}`, family: 'Targets', input_names: [project], date, hard_required: [] })),
	)

	return { date, tasks: [...sources_tasks, ...targets_tasks] }
}

async function plan_rebuild_task({ id, family, input_names, companion_names = [], date, hard_required }: {
	id: TaskId
	family: TaskFamily
	input_names: string[]
	// Inputs whose change rebuilds the task, but whose presence alone gives it nothing to build from.
	companion_names?: string[]
	date: string
	hard_required: string[]
}): Promise<PlannedTask> {
	const resolved = await Promise.all([...input_names, ...companion_names].map(async name => ({ name, path: await resolve_dated_file({ dir: 'raw', prefix: name, date, ext: 'tbta.sqlite' }) })))

	for (const name of hard_required) {
		if (!resolved.find(r => r.name === name)?.path) {
			throw new Error(`${name} database not found for ${id} migration.`)
		}
	}

	const present = resolved.filter((r): r is { name: string, path: string } => Boolean(r.path))
	const buildable = present.some(r => input_names.includes(r.name))
	const all_inputs = present.map(r => r.path)
	const changed_inputs = present.filter(r => extract_date(r.path) === date).map(r => r.path)

	const previous_output_file = await latest_previous_output_file({ id, date })
	// !buildable means no raw input has ever been staged for this task -- distinct from
	// "no prior output exists", which without this check would otherwise read as "do a full build"
	// with nothing to build from (relevant once a project can be registered before its first raw
	// file lands, now that each target-language project is independently plannable).
	const changed = buildable && (changed_inputs.length > 0 || !previous_output_file)

	const output_file = changed ? `raw/${id}_${date}.tabitha.sqlite` : previous_output_file!

	return {
		id,
		changed,
		reason: describe_reason(),
		migrate_args: !changed ? [] : previous_output_file ? changed_inputs : all_inputs,
		output_file,
		previous_output_file,
		family,
	}

	function describe_reason(): string {
		if (!buildable) return 'no raw input has ever been staged for this task'
		if (!changed) return `no inputs changed since ${previous_output_file}`
		if (previous_output_file) return `${changed_inputs.length}/${all_inputs.length} input(s) changed`
		return 'no prior output exists -- full build'
	}
}

// A raw input's resolved path carries the date it was actually staged under (see staging's
// content-hash dedup) -- if that date isn't today's run date, staging determined it was unchanged
// and skipped restaging it, so it doesn't need reprocessing this run.
function extract_date(path: string): string | undefined {
	return path.match(/_(\d{4}-\d{2}-\d{2})\.(?:tbta|tabitha)\.sqlite$/)?.[1]
}

// The prior run's output to copy forward from -- explicitly excludes today's date, since a
// resumed run may already have a partially-written today's file on disk that must not be
// mistaken for "the previous run's" output.
async function latest_previous_output_file({ id, date }: {
	id: string
	date: string
}): Promise<string | undefined> {
	// Scanning from 'raw' (rather than baking it into the pattern and scanning from '.') keeps the
	// match a bare filename -- Bun's Glob otherwise returns the traversed directory portion using the
	// OS-native separator, which broke this on Windows (backslash) despite the forward-slash pattern.
	// A date-shaped wildcard, not `*`, so e.g. Sources never matches Sources_Complex_* (which would
	// otherwise sort after every Sources_<date> file and be picked as "the latest Sources output").
	const files = Array.from(new Glob(`${id}_????-??-??.tabitha.sqlite`).scanSync('raw')).filter(file => !file.includes(`_${date}.`))
	files.sort() // lexicographical sort will serve correctly for YYYY-MM-DD
	const latest = files.pop()
	return latest ? `raw/${latest}` : undefined
}
