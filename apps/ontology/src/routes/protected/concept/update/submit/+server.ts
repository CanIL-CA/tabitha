import { apply_change_directly, edit_suggested_change, get_and_validate_change, suggest_change } from '#lib/server/changes/changes.js'
import { parse_concept_submission } from '#lib/server/changes/concept_submission.js'
import { error } from '@sveltejs/kit'
import { read_json_body } from '@tabitha/api-client'
import type { RequestHandler } from './$types'
import { concepts_match } from '@tabitha/domain/ontology'

export async function POST({ request, locals }: Parameters<RequestHandler>[0]) {
	const { change_id, comment, how_to, ...data } = await read_json_body({ request, parse: parse_concept_submission })
	if (how_to) {
		throw error(400, 'A how-to entry can only be added with a new concept. Edit it from its own page.')
	}
	const is_editing_suggestion = change_id !== undefined

	if (is_editing_suggestion) {
		const change = await get_and_validate_change({ id: change_id, locals, action: 'update' })
		if (!concepts_match({ a: change.concept, b: data })) {
			throw error(400, 'The specified change does not apply to the concept in the data.')
		}
	}

	const can_apply_directly = locals.user!.permissions.can_update
	const submission = { db: locals.db_ontology, action: 'update' as const, data, user: locals.user!, comment }

	try {
		const applied = is_editing_suggestion
			? await edit_suggested_change({ ...submission, id: change_id })
			: can_apply_directly ? await apply_change_directly(submission) : await suggest_change(submission)
		return Response.json({ applied })
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : String(err)
		throw error(500, `Failed to record update: ${message}`)
	}
}
