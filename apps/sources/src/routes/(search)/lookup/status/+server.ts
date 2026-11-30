import { lookup_by_source_text } from '#lib/data/by_source_text.js'
import { get_verse_statuses } from '#lib/data/status.js'
import type { RequestHandler } from './$types'
import type { Reference } from '@tabitha/types'

export async function POST({ locals: { source_db }, request }: Parameters<RequestHandler>[0]) {
	const references: Reference[] = await request.json()

	const results = await lookup_by_source_text({
		references,
		source_db,
		lookup: get_verse_statuses,
		fallback: reference => ({ reference, status: 'Not Started' }),
	})

	return Response.json(results)
}
