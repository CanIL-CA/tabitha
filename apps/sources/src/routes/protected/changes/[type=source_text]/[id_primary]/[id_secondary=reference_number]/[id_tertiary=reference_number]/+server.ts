import { get_change_diff_encodings } from '#lib/server/changes.js'
import { error } from '@sveltejs/kit'
import { parse_reference_number } from '@tabitha/domain'
import type { RequestHandler } from './$types'

export async function GET({ locals, url, params: { type, id_primary, id_secondary, id_tertiary } }: Parameters<RequestHandler>[0]) {
	const batch_id = parse_reference_number(url.searchParams.get('batch_id') ?? '')
	if (batch_id === undefined) throw error(400, 'A numeric batch_id is required.')

	const reference = { type, id_primary, id_secondary, id_tertiary }
	const encodings = await get_change_diff_encodings({ db: locals.db, reference, batch_id })
	if (!encodings) throw error(404, 'That change was not found.')

	return Response.json(encodings)
}
