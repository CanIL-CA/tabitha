import { get_change_log, transform_batches_with_users } from '#lib/server/changes.js'
import type { PageServerLoad } from './$types'

export async function load({ locals, params: { type } }: Parameters<PageServerLoad>[0]) {
	const batches = await get_change_log({ db: locals.db, type })

	return {
		batches: await transform_batches_with_users({ batches, locals }),
	}
}
