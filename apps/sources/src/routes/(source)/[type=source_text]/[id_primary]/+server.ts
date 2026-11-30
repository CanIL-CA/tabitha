import { get_secondary_ids } from '#lib/data/read.js'
import type { RequestHandler } from './$types'

export async function GET({ locals: { db }, params: { id_primary } }: Parameters<RequestHandler>[0]) {
	const results = await get_secondary_ids({ db, id_primary })
	return Response.json(results)
}
