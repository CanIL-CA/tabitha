import { list_primary_ids } from '@tabitha/domain/source'
import type { RequestHandler } from './$types'

export async function GET({ params: { type } }: Parameters<RequestHandler>[0]) {
	const results = list_primary_ids(type)
	return Response.json(results)
}
