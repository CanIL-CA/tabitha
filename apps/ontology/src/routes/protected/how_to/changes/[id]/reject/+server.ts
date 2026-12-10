import { read_json_body } from '@tabitha/api-client'
import { error } from '@sveltejs/kit'
import { parse_rejection_submission } from '#lib/server/changes/rejection_submission.js'
import { reject_how_to_change, transform_how_to_changes_with_users } from '#lib/server/how_to/how_to.js'
import type { RequestHandler } from './$types'

export async function POST({ params, request, locals }: Parameters<RequestHandler>[0]) {
	const id = Number(params.id)
	if (!Number.isInteger(id)) {
		throw error(400, `Invalid change id '${params.id}'.`)
	}
	const { reason } = await read_json_body({ request, parse: parse_rejection_submission })

	const rejected = await reject_how_to_change({ db: locals.db_ontology, user: locals.user!, id, reason })
	const [change] = await transform_how_to_changes_with_users({ changes: [rejected], locals })
	return Response.json({ change })
}
