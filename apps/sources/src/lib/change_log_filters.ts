import type { ChangeLogBatch } from '#lib/types.js'

export type ChangeLogFilterValues = {
	since: string
	before: string
}

export const NO_CHANGE_LOG_FILTERS: ChangeLogFilterValues = { since: 'all', before: 'all' }

type ParseChangeLogFiltersOptions = {
	readonly search_params: URLSearchParams
}

export const parse_change_log_filters = ({ search_params }: ParseChangeLogFiltersOptions): ChangeLogFilterValues => ({
	since: search_params.get('since') ?? NO_CHANGE_LOG_FILTERS.since,
	before: search_params.get('before') ?? NO_CHANGE_LOG_FILTERS.before,
})

// Leaves out filters still at 'all', so the URL only shows what was actually chosen.
export const to_change_log_filter_params = (filters: ChangeLogFilterValues): URLSearchParams =>
	new URLSearchParams(Object.entries(filters).filter(([key, value]) => value !== NO_CHANGE_LOG_FILTERS[key as keyof ChangeLogFilterValues]))

const version_as_number = (version: string): number => {
	const [major, minor, patch] = version.split('.').map(Number)
	return major * 10_000_000 + minor * 10_000 + patch
}

type FilterChangeBatchesOptions = ChangeLogFilterValues & {
	readonly batches: ChangeLogBatch[]
}

// 'since' is exclusive and 'before' is inclusive
export const filter_change_batches = ({ batches, since, before }: FilterChangeBatchesOptions): ChangeLogBatch[] => {
	if (since === 'all' && before === 'all') return batches

	const since_number = since === 'all' ? 0 : version_as_number(since)
	const before_number = before === 'all' ? Number.MAX_VALUE : version_as_number(before)

	return batches.filter(({ version }) => {
		if (!version) return false
		const as_number = version_as_number(version)
		return as_number > since_number && as_number <= before_number
	})
}
