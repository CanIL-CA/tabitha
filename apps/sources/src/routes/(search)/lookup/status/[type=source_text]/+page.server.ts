import { get_all_book_statuses } from '#lib/data/status.js'
import { get_grouping, primary_id_index } from '@tabitha/domain/source'
import type { PageServerLoad } from './$types'

export async function load({ locals: { db }, params: { type } }: Parameters<PageServerLoad>[0]) {
	const statuses = await get_all_book_statuses({ db, type })

	const statuses_in_order = statuses.toSorted((a, b) => primary_id_index(a.reference) - primary_id_index(b.reference))
	const statuses_by_group = Map.groupBy(statuses_in_order, ({ reference }) => get_grouping(reference))

	const status_groups = [...statuses_by_group].flatMap(([group_name, group_statuses]) =>
		group_name ? [{ group_name, statuses: group_statuses }] : [])

	return {
		status_groups,
	}
}
