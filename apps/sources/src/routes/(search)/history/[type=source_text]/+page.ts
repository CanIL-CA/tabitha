import { parse_change_log_filters } from '#lib/change_log_filters.js'
import type { PageLoad } from './$types'

// Spreads `data` back in, since a universal load's return value replaces the server load's.
export function load({ data, url }: Parameters<PageLoad>[0]) {
	return { ...data, filters: parse_change_log_filters({ search_params: url.searchParams }) }
}
