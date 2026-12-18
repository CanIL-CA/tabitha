import { SCHEDULER_TOKEN } from '$app/env/private'
import { PUBLIC_ONTOLOGY_API_HOST } from '$app/env/public'
import { error } from '@sveltejs/kit'
import { env } from 'cloudflare:workers'
import { is_scheduler_authorized } from '@tabitha/auth'
import { update_examples } from '#lib/exhaustive_examples/run_update.js'
import type { RequestHandler } from './$types'

/**
 * Called by the `scheduler` Worker's cron through a service binding (ADR 0018) -- SvelteKit's
 * Cloudflare adapter only exposes `fetch`, so a cron can't reach the app any other way.
 */
export async function POST({ request }: Parameters<RequestHandler>[0]) {
	if (!is_scheduler_authorized({ authorization_header: request.headers.get('authorization'), expected_token: SCHEDULER_TOKEN })) {
		throw error(401, 'Unauthorized')
	}

	return Response.json(await update_examples({ env, ontology_api_host: PUBLIC_ONTOLOGY_API_HOST, scheduler_token: SCHEDULER_TOKEN }))
}
