/// <reference types="svelte" />
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import type { OntologyUser } from '@tabitha/auth'
import type { SourceText } from '@tabitha/domain/source'
import type { SaveResult } from '#lib/types.js'

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			db_ontology: D1DatabaseSession
			db_auth: D1DatabaseSession
			source_db: (text: SourceText) => D1DatabaseSession
			user: OntologyUser | undefined
		}
		interface PageState {
			save_result?: SaveResult
		}
	}
}
