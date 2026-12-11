import { apply_single_change_directly } from '#lib/server/changes.js'
import { parse_new_source_submission } from '#lib/server/source_submission.js'
import { error } from '@sveltejs/kit'
import { read_json_body } from '@tabitha/api-client'
import type { RequestHandler } from './$types'
import type { NewSourceChange } from '#lib/types.ts'

export async function POST({ request, locals, params: { type, id_primary, id_secondary, id_tertiary } }: Parameters<RequestHandler>[0]) {
	const submission = await read_json_body({ request, parse: parse_new_source_submission })

	const reference = { type, id_primary, id_secondary, id_tertiary }

	const change: NewSourceChange = {
		reference,
		user_id: locals.user!.id!,
		...submission,
	}

	if (!locals.user!.permissions.can_update) {
		throw error(401, 'You need permission to update a source.')
	}

	try {
		await apply_single_change_directly({ db: locals.db, ontology_db: locals.ontology_db, change })
		return Response.json({ applied: true })
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : String(err)
		throw error(500, `Failed to record update for ${id_primary} ${id_secondary}:${id_tertiary}: ${message}`)
	}
}
