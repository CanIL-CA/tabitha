import { apply_change_directly, edit_suggested_change, get_and_validate_change, suggest_change } from '#lib/server/changes/changes.js'
import { get_concept_for_update } from '#lib/server/changes/concepts.js'
import { parse_concept_submission } from '#lib/server/changes/concept_submission.js'
import { submit_how_to_create } from '#lib/server/how_to/how_to.js'
import { how_to_entry_allowed } from '#lib/concept_form/how_to_entry.js'
import { error } from '@sveltejs/kit'
import { read_json_body } from '@tabitha/api-client'
import type { RequestHandler } from './$types'

export async function POST({ request, locals }: Parameters<RequestHandler>[0]) {
	const { change_id, comment, how_to, ...data } = await read_json_body({ request, parse: parse_concept_submission })

	const existing = await get_concept_for_update({ db: locals.db_ontology, concept_key: data })
	if (existing) {
		throw error(400, 'A concept with this stem, sense, and part of speech already exists.')
	}

	const is_editing_suggestion = change_id !== undefined
	if (how_to && !how_to_entry_allowed({ permissions: locals.user!.permissions, level: data.level, is_editing_suggestion })) {
		throw error(403, 'Only someone who can add and update concepts directly can add a how-to entry with a new level 2 or 3 concept.')
	}
	if (is_editing_suggestion) {
		await get_and_validate_change({ id: change_id, locals, action: 'create' })
	}

	const can_apply_directly = locals.user!.permissions.can_add
	const submission = { db: locals.db_ontology, action: 'create' as const, data, user: locals.user!, comment }

	let applied: boolean
	try {
		applied = is_editing_suggestion
			? await edit_suggested_change({ ...submission, id: change_id })
			: can_apply_directly ? await apply_change_directly(submission) : await suggest_change(submission)
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : String(err)
		throw error(500, `Failed to create concept: ${message}`)
	}

	// A concept that was approved but couldn't be applied doesn't exist yet, so its how-to entry has nothing to attach to
	if (how_to && applied) {
		const { stem, sense, part_of_speech } = data
		await submit_how_to_create({ db: locals.db_ontology, user: locals.user!, fields: { stem, sense, part_of_speech, ...how_to } })
	}
	return Response.json({ applied })
}
