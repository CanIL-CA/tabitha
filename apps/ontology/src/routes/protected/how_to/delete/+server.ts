import { read_json_body } from '@tabitha/api-client'
import { parse_how_to_deletion } from '#lib/server/how_to/how_to_submission.js'
import { submit_how_to_delete } from '#lib/server/how_to/how_to.js'
import type { RequestHandler } from './$types'

export async function POST({ request, locals }: Parameters<RequestHandler>[0]) {
	const { id, comment } = await read_json_body({ request, parse: parse_how_to_deletion })
	const applied = await submit_how_to_delete({ db: locals.db_ontology, user: locals.user!, id, comment })
	return Response.json({ applied })
}
