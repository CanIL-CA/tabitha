/**
 * The naming convention for migration outputs: raw/ and snapshots/ files, their R2 keys, and the
 * D1 databases deployed from them. A name is `<family>_<run>[.<extension>]`, where the run is the
 * migration's date, plus `-<n>` for the nth run on the same day (the first run has no suffix):
 *
 * - `Targets_Tagalog_2026-12-04.tabitha.sqlite`: family `Targets_Tagalog`, run `2026-12-04`
 * - `Targets_Tagalog_2026-12-04-2`: the day's second run, as a D1 database name
 *
 * Parse and sort these names here rather than with a local date pattern: a plain alphabetical sort
 * puts `2026-12-04-2.` before `2026-12-04.`, since `-` sorts before `.`.
 */
export type DatedName = {
	family: string
	run: string
	date: string
	sequence: number
	extension?: string
}

const DATED_NAME = /^(?<family>.+)_(?<run>(?<date>\d{4}-\d{2}-\d{2})(?:-(?<sequence>\d+))?)(?:\.(?<extension>.+))?$/

export function parse_dated_name(name: string): DatedName | undefined {
	const groups = DATED_NAME.exec(name)?.groups
	if (!groups) return undefined

	return {
		family: groups.family,
		run: groups.run,
		date: groups.date,
		sequence: groups.sequence ? Number(groups.sequence) : 1,
		extension: groups.extension,
	}
}

/** `{ date: '2026-12-04', sequence: 1 }` -> `2026-12-04`; `sequence: 2` -> `2026-12-04-2`. */
export function run_name({ date, sequence }: {
	date: string
	sequence: number
}): string {
	return sequence > 1 ? `${date}-${sequence}` : date
}

/** A sorted copy of `names`, oldest run first. Undated names sort before dated ones. */
export function sort_by_run(names: string[]): string[] {
	return names.toSorted((a, b) => {
		const parsed_a = parse_dated_name(a)
		const parsed_b = parse_dated_name(b)
		if (!parsed_a || !parsed_b) return Number(Boolean(parsed_a)) - Number(Boolean(parsed_b))

		return parsed_a.date.localeCompare(parsed_b.date) || parsed_a.sequence - parsed_b.sequence
	})
}
