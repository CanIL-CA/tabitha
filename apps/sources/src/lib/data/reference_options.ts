import { create_sources_client } from '@tabitha/api-client'
import { list_primary_ids, SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import type { PrimaryIdReference, SecondaryIdReference } from '@tabitha/types'

const sources_client = create_sources_client({ base_url: '/' })

function sort_numerically(ids: string[]): string[] {
	return ids.toSorted((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

export function fetch_types(): SourceText[] {
	return [...SOURCE_TEXTS]
}

export function fetch_primary_ids(type: string): string[] {
	return list_primary_ids(type as SourceText)
}

export async function fetch_secondary_ids(ref: PrimaryIdReference): Promise<string[]> {
	return sort_numerically(await sources_client.get_secondary_ids(ref))
}

export async function fetch_tertiary_ids(ref: SecondaryIdReference): Promise<string[]> {
	return sort_numerically(await sources_client.get_tertiary_ids(ref))
}
