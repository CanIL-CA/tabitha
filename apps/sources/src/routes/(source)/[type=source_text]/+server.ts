import { list_primary_ids } from '@tabitha/domain/source'
import type { RequestHandler } from './$types'
import type { PrimaryId } from '@tabitha/types'

export async function GET({ params: { type } }: Parameters<RequestHandler>[0]) {
	const results = list_primary_ids(type).map<PrimaryId>(id_primary => ({ id_primary }))
	return Response.json(results)
}
