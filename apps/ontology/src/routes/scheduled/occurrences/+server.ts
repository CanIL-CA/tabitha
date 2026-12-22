import { SCHEDULER_TOKEN } from '$app/env/private'
import { error } from '@sveltejs/kit'
import { env } from 'cloudflare:workers'
import { with_timeout } from '@tabitha/d1'
import { is_scheduler_authorized } from '@tabitha/auth'
import { parse_occurrences_request, replace_occurrences } from '#lib/server/scheduled_occurrences.js'
import type { RequestHandler } from './$types'

/**
 * Called by Sources' scheduled examples update (apps/sources/src/routes/scheduled/examples) once its last
 * out-of-date verse is rebuilt, with each concept's count across every source text.
 */
export async function POST({ request }: Parameters<RequestHandler>[0]) {
	if (!is_scheduler_authorized({ authorization_header: request.headers.get('authorization'), expected_token: SCHEDULER_TOKEN })) {
		throw error(401, 'Unauthorized')
	}

	const parsed = parse_occurrences_request(await request.json().catch(() => null))
	if ('error' in parsed) throw error(400, parsed.error)

	// Longer than a page request's: D1 lets one query or batch run 30 s and retries failed reads
	const db = with_timeout({ db: env.DB_Ontology.withSession(), timeout_ms: 60_000 })
	const result = await replace_occurrences({ db, occurrences: parsed.occurrences })
	console.info(`Concepts.occurrences replaced: ${result.counted_concepts} concepts counted from ${parsed.occurrences.length} sent`)
	return Response.json(result)
}
