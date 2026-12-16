import { get_change_log, transform_batches_with_users } from '#lib/server/changes.js'
import type { PageServerLoad } from './$types'

export async function load({ locals, params: { type } }: Parameters<PageServerLoad>[0]) {
	const batches = await get_change_log({ db: locals.db, type })

	// Only show applied batches in the public change log
	const applied_batches = batches.filter(batch => !!batch.applied_date)
	
	return {
		source: type,
		batches: await transform_batches_with_users({ batches: applied_batches, locals }),
	}
}
