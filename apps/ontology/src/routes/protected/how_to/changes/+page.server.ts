import { can_approve_how_to_change } from '#lib/how_to/how_to.js'
import { get_how_to_changes, transform_how_to_changes_with_users } from '#lib/server/how_to/how_to.js'
import type { PageServerLoad } from './$types'

export async function load({ locals }: Parameters<PageServerLoad>[0]) {
	const can_update = locals.user!.permissions.can_update
	const changes = (await get_how_to_changes(locals.db_ontology))
		.map(change => ({ ...change, can_approve: can_approve_how_to_change({ change, can_update }) }))

	return {
		changes: await transform_how_to_changes_with_users({ changes, locals }),
	}
}
