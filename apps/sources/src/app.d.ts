import type { D1DatabaseSession } from '@cloudflare/workers-types'
import type { SourceText } from '@tabitha/domain'
import type { SourcesUser } from '@tabitha/auth'

// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			// The database of the route's [type=source_text]. Left unset on routes outside that
			// segment, which pick a text's database through source_db.
			db: D1DatabaseSession
			source_db: (text: SourceText) => D1DatabaseSession
			db_auth: D1DatabaseSession
			// Read only: the feature definitions (docs/decisions/0029-feature-definitions-in-the-ontology.md)
			ontology_db: D1DatabaseSession
			user: SourcesUser | undefined
		}
		// interface PageData {}
	}
}

export {}
