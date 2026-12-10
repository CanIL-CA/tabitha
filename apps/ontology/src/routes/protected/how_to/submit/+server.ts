import { read_json_body } from '@tabitha/api-client'
import { parse_how_to_submission } from '#lib/server/how_to/how_to_submission.js'
import { submit_how_to_create, submit_how_to_update } from '#lib/server/how_to/how_to.js'
import type { RequestHandler } from './$types'

// Saves a new entry, or an edit to the entry whose id the body carries
export async function POST({ request, locals }: Parameters<RequestHandler>[0]) {
	const { id, comment, ...fields } = await read_json_body({ request, parse: parse_how_to_submission })
	const submission = { db: locals.db_ontology, user: locals.user!, fields, comment }

	const applied = id === undefined
		? await submit_how_to_create(submission)
		: await submit_how_to_update({ ...submission, id })
	return Response.json({ applied })
}
