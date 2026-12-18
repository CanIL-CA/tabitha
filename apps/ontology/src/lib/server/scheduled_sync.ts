import { create_concept_embedder, sync_concept_embeddings, type ConceptIndex, type GatewayEnv } from './concept_embeddings'
import { get_all_concepts } from './ontology'
import { with_timeout } from '@tabitha/d1'
import type { D1Database } from '@cloudflare/workers-types'

type ScheduledSyncEnv = GatewayEnv & {
	readonly DB_Ontology: D1Database
	readonly VECTORIZE_Concepts: ConceptIndex
}

type ScheduledSyncSummary = {
	readonly embedded: number
	readonly unchanged: number
	readonly failed: number
}

/**
 * The app's recurring sync, triggered by the `scheduler` Worker's cron (ADR 0018): it embeds concepts
 * whose text changed since the last run, including how-to entries, which stand in for the gloss of
 * concepts not yet in the ontology.
 */
export async function run_scheduled_sync(env: ScheduledSyncEnv): Promise<ScheduledSyncSummary> {
	// Longer than a page request's: D1 lets one query or batch run 30 s and retries failed reads
	const db = with_timeout({ db: env.DB_Ontology.withSession(), timeout_ms: 60_000 })
	const embeddings = await sync_concept_embeddings({
		concepts: await get_all_concepts(db),
		index: env.VECTORIZE_Concepts,
		embedder: create_concept_embedder(env),
	})
	// console.error, not info, when any failed: Workers Issues only alerts on errors, and a failed
	// embedding otherwise just waits silently for the next sync's retry.
	const log = embeddings.failed > 0 ? console.error : console.info
	log(`Concept embeddings synced: ${embeddings.embedded} embedded, ${embeddings.unchanged} unchanged, ${embeddings.failed} failed`)

	return embeddings
}
