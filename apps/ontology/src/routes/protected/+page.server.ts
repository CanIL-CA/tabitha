import { count_changes_awaiting_approval } from '#lib/server/changes/changes.js'
import { count_how_to_changes_awaiting_approval } from '#lib/server/how_to/how_to.js'
import type { PageServerLoad } from './$types'

export async function load({ locals }: Parameters<PageServerLoad>[0]) {
	const db = locals.db_ontology
	const [awaiting_approval_count, how_to_awaiting_approval_count] = await Promise.all([
		count_changes_awaiting_approval({ db, permissions: locals.user?.permissions }),
		count_how_to_changes_awaiting_approval({ db, can_update: locals.user?.permissions.can_update }),
	])
	return { awaiting_approval_count, how_to_awaiting_approval_count }
}
