import { building } from '$app/env'
import { PUBLIC_CORS_ALLOW_LOCALHOST, PUBLIC_ONTOLOGY_API_HOST, PUBLIC_RATE_LIMIT_DISABLED, PUBLIC_SERVICE_BINDINGS_DISABLED, PUBLIC_TARGETS_API_HOST } from '$app/env/public'
import { use_service_bindings } from '@tabitha/api-client'
import { create_cors_handle } from '@tabitha/cors'
import { with_timeout } from '@tabitha/d1'
import { noindex_handle } from '@tabitha/noindex'
import { create_rate_limit_handle } from '@tabitha/rate-limit'
import type { SourceText } from '@tabitha/types/source'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { sequence, type Handle } from '@sveltejs/kit/hooks'
import { env } from 'cloudflare:workers'

use_service_bindings({
	routes: [
		{ base_url: PUBLIC_ONTOLOGY_API_HOST, binding: env.ONTOLOGY },
		{ base_url: PUBLIC_TARGETS_API_HOST, binding: env.TARGETS },
	],
	disabled: Boolean(PUBLIC_SERVICE_BINDINGS_DISABLED),
})

const cors_handle = create_cors_handle({ allow_localhost: Boolean(PUBLIC_CORS_ALLOW_LOCALHOST) })
const rate_limit_handle = create_rate_limit_handle({ env, disabled: Boolean(PUBLIC_RATE_LIMIT_DISABLED) })

// One database per source text, per SOURCE_TEXTS (docs/decisions/0027-per-text-sources-databases.md).
// Sessions open on first use, so a request only opens the texts it reads.
const db_config_handle: Handle = async function db_config_handle({ event, resolve }) {
	const sessions = new Map<SourceText, D1DatabaseSession>()
	event.locals.source_db = text => {
		const open = sessions.get(text) ?? open_session(text)
		sessions.set(text, open)
		return open
	}

	const text = event.params.type as SourceText | undefined
	if (text) {
		event.locals.db = event.locals.source_db(text)
	}

	return resolve(event)
}

function open_session(text: SourceText): D1DatabaseSession {
	const binding = `DB_Sources_${text}` as const
	const db = env[binding]
	if (!db && !building) {
		throw new Error(`database missing from env for source text "${text}" (expected binding "${binding}")`)
	}

	return db && with_timeout({ db: db.withSession() })
}

export const handle = sequence(noindex_handle, cors_handle, rate_limit_handle, db_config_handle)
