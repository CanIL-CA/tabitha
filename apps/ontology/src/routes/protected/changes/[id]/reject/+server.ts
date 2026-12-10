import { read_json_body } from '@tabitha/api-client'
import { error } from '@sveltejs/kit'
import { can_approve_change, get_change, is_open_suggestion, reject_change, transform_with_users } from '#lib/server/changes/changes.js'
import { parse_rejection_submission } from '#lib/server/changes/rejection_submission.js'
import type { RequestHandler } from './$types'

export async function POST({ params, request, locals }: Parameters<RequestHandler>[0]) {
	const id = Number(params.id)
	const { reason } = await read_json_body({ request, parse: parse_rejection_submission })

	const change = await get_change({ db: locals.db_ontology, id })
	if (!change) {
		throw error(404, 'Change not found.')
	}
	if (!is_open_suggestion(change)) {
		throw error(409, `Change ${id} isn't a suggestion waiting for review, so it can't be rejected.`)
	}
	if (!can_approve_change({ change, permissions: locals.user!.permissions })) {
		throw error(403, `You must have permission to ${change.action === 'create' ? 'add' : 'update'} a concept in the Ontology to reject this suggestion.`)
	}

	const rejected = await reject_change({ db: locals.db_ontology, id, user: locals.user!, reason })
	const [rejected_with_user] = await transform_with_users({ changes: [rejected], locals })

	return Response.json({ change: rejected_with_user })
}
