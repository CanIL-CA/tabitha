import { create_sources_client } from '@tabitha/api-client'
import { get_grouping, list_primary_ids, SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import type { PrimaryIdReference, SecondaryIdReference } from '@tabitha/types'
import type { PrimaryIdGroup } from '#lib/types.js'

const sources_client = create_sources_client({ base_url: '/' })

function sort_numerically(ids: string[]): string[] {
	return ids.toSorted((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

export function fetch_types(): string[] {
	return [...SOURCE_TEXTS]
}

export function fetch_primary_ids(type: string): string[] {
	return list_primary_ids(type as SourceText)
}

/** Primary ids already in display order, split into the type's named groups; ids outside every group (or all of them, for a type with no groups) stay ungrouped. */
export function group_primary_ids({ type, ids }: { type: string, ids: string[] }): PrimaryIdGroup[] {
	const ids_by_label = Map.groupBy(ids, id => get_grouping({ type, id_primary: id }) ?? null)
	const groups = [...ids_by_label].map(([label, grouped_ids]) => ({ label, ids: grouped_ids }))

	return groups.toSorted((a, b) => Number(a.label === null) - Number(b.label === null))
}

export async function fetch_secondary_ids(ref: PrimaryIdReference): Promise<string[]> {
	return sort_numerically(await sources_client.get_secondary_ids(ref))
}

export async function fetch_tertiary_ids(ref: SecondaryIdReference): Promise<string[]> {
	return sort_numerically(await sources_client.get_tertiary_ids(ref))
}
