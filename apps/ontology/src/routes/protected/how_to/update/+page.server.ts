import { error } from '@sveltejs/kit'
import { hint_fields } from '#lib/how_to/how_to.js'
import { get_how_to_entry, get_pending_how_to_changes_for_entry } from '#lib/server/how_to/how_to.js'
import type { PageServerLoad } from './$types'

// Reaching this page only requires PROTECTED_ACCESS (enforced in hooks.server.ts for all /protected routes):
// a user who can't update concepts can still submit an edit, which waits for approval.
export async function load({ url: { searchParams }, locals }: Parameters<PageServerLoad>[0]) {
	const id = Number(searchParams.get('id'))
	if (!Number.isInteger(id)) {
		throw error(400, "Expected an 'id' parameter with the how-to entry's id")
	}

	const entry = await get_how_to_entry({ db: locals.db_ontology, id })
	if (!entry) {
		throw error(404, 'How-to entry not found.')
	}

	return {
		id,
		fields: hint_fields(entry),
		pending_changes: await get_pending_how_to_changes_for_entry({ db: locals.db_ontology, how_to_id: id }),
	}
}
