import { list_backups } from '#lib/server/backups.js'
import type { PageServerLoad } from './$types'

export async function load({ locals: { source_db } }: Parameters<PageServerLoad>[0]) {
	return {
		source_texts: await list_backups({ source_db }),
	}
}
