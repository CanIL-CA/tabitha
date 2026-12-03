/**
 * Canonical registry of target-language projects, each backed by its own D1 database (one
 * `DB_Targets_<project>` binding per entry -- see apps/targets/wrangler.jsonc). This is the single
 * source of truth driving route validation, binding resolution, and the migration pipeline's
 * per-project task list; add a new project here first, then provision its database and binding.
 */
export const TARGET_PROJECTS = ['English', 'Swahili', 'Indonesian', 'Tagalog'] as const

export type TargetProject = typeof TARGET_PROJECTS[number]

// TBTA's audiences for each project, in the order of that project's database's Properties.Audiences.
// An audience's number (its position, from 1) is what the engine takes; the name is how TBTA's own
// screens show it.
export const AUDIENCES_BY_PROJECT: Record<TargetProject, string[]> = {
	'English': [
		'Churched Adults',
		'Unchurched Adults',
		'Unchurched Adults with Equivalent Statements',
		'Unchurched Children',
		'Literal - no implicit info',
	],
	'Indonesian': [
		'Unchurched Adults',
	],
	'Swahili': [
		'Literal',
		'Dynamic',
		'All Helps',
	],
	'Tagalog': [
		'Churched Adults',
		'Unchurched Adults',
		'Churched Adults - TAP',
	],
}

export const PREFERRED_AUDIENCE: Record<TargetProject, string> = {
	'English': 'Unchurched Adults',
	'Indonesian': 'Unchurched Adults',
	'Swahili': 'All Helps',
	'Tagalog': 'Unchurched Adults',
}

/** The audience numbers TBTA's engine accepts for a project, from 1 in `AUDIENCES_BY_PROJECT` order. */
export function audience_numbers(project: TargetProject): number[] {
	return AUDIENCES_BY_PROJECT[project]?.map((_name, index) => index + 1) ?? []
}

/** The name of a project's audience number, or undefined for a number the project doesn't have. */
export function audience_name({ project, audience }: {
	project: TargetProject
	audience: number
}): string | undefined {
	return AUDIENCES_BY_PROJECT[project]?.[audience - 1]
}

/** The audience number of a project's audience name, or undefined for a name the project doesn't have. */
export function audience_number({ project, name }: {
	project: TargetProject
	name: string
}): number | undefined {
	const index = AUDIENCES_BY_PROJECT[project]?.indexOf(name) ?? -1
	return index === -1 ? undefined : index + 1
}
