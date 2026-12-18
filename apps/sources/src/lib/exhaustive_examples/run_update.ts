import type { D1Database, D1DatabaseSession } from '@cloudflare/workers-types'
import { with_timeout } from '@tabitha/d1'
import { SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import { format_concept_key } from '@tabitha/domain/ontology'
import type { ConceptKey } from '@tabitha/types'
import type { GeneratorBinding } from '#lib/generation/generator.ts'
import { get_next_version } from '#lib/server/changes.ts'
import { record_occurrences, type VerseToRecord } from './record_occurrences'

// A request can reach only 32 Workers through service bindings, counting the scheduler's call here and
// this run's call to the Ontology. Each text's share is generated in batches of 50 (GENERATION_BATCH_SIZE),
// so a run makes at most 750 / 50 = 15 generator calls, plus one per text for a last partial batch.
const MAX_VERSES_PER_RUN = 750

// Longer than a page request's: D1 lets one query or batch run 30 s and retries failed reads
const D1_TIMEOUT_MS = 60_000

type ExamplesUpdateEnv = {
	readonly DB_Ontology: D1Database
	readonly GENERATOR: GeneratorBinding
} & Record<`DB_Sources_${SourceText}`, D1Database>

type ExamplesUpdateSummary = {
	updated_verses: number
	failed_verses: number
	recalculated_ontology_occurrences: boolean
}

type ConceptOccurrences = ConceptKey & { occurrences: number }

/**
 * The recurring update of the Exhaustive_Examples, triggered by the `scheduler` Worker's cron (ADR 0018).
 * Each run rebuilds up to MAX_VERSES_PER_RUN verses, across the source texts, whose examples weren't built
 * with the Ontology's current complex concept insertion rules: a NULL `examples_rules_version` (an edited
 * verse) or a different one (new rules). A text's patch version goes up on the run that rebuilds its last
 * out-of-date verse, so a full rebuild is one new version. Once no text has any left, the Ontology
 * recalculates its concepts' occurrences.
 * @param ontology_api_host where the Ontology's /scheduled/occurrences is; Sources' global fetch reaches it
 * through the ONTOLOGY service binding (`use_service_bindings` in hooks.server.ts)
 * @param scheduler_token the token the Ontology accepts on its scheduled endpoints
 */
export async function update_examples({ env, ontology_api_host, scheduler_token }: {
	env: ExamplesUpdateEnv
	ontology_api_host: string
	scheduler_token: string
}): Promise<ExamplesUpdateSummary> {
	const db_ontology = with_timeout({ db: env.DB_Ontology.withSession(), timeout_ms: D1_TIMEOUT_MS })
	const rules_version = await read_rules_version(db_ontology)

	let updated_verses = 0
	let failed_verses = 0
	let has_waiting_verses = false
	for (const text of SOURCE_TEXTS) {
		const db_source = open_sources_db({ env, text })

		const verses = await find_verses_to_update({ db_source, rules_version, limit: MAX_VERSES_PER_RUN - updated_verses })
		if (verses.length > 0) {
			const { warnings, failures } = await record_occurrences({ db_ontology, db_source, verses, generator: env.GENERATOR, rules_version })
			for (const warning of warnings) console.warn(warning)
			// console.error so Workers Issues alerts: these verses are marked current without their complex concepts
			for (const failure of failures) console.error(`Examples built without complex concepts: ${failure}`)
			updated_verses += verses.length
			failed_verses += failures.length
		}

		const is_text_finished = await count_verses_to_update({ db_source, rules_version }) === 0
		if (is_text_finished && verses.length > 0) await bump_patch_version(db_source)
		has_waiting_verses ||= !is_text_finished
	}

	const is_everything_updated = updated_verses > 0 && !has_waiting_verses
	if (is_everything_updated) {
		await recalculate_ontology_occurrences({ ontology_api_host, scheduler_token, occurrences: await count_occurrences(env) })
	}

	console.info(`Exhaustive examples: ${updated_verses} verses rebuilt (${failed_verses} without complex concepts), ${has_waiting_verses ? 'more waiting' : 'none waiting'}`)
	return { updated_verses, failed_verses, recalculated_ontology_occurrences: is_everything_updated }
}

function open_sources_db({ env, text }: { env: ExamplesUpdateEnv, text: SourceText }): D1DatabaseSession {
	return with_timeout({ db: env[`DB_Sources_${text}`].withSession(), timeout_ms: D1_TIMEOUT_MS })
}

async function read_rules_version(db_ontology: D1DatabaseSession): Promise<number> {
	const rules_version = await db_ontology.prepare('SELECT ComplexConceptInsertionRulesVersion AS rules_version FROM Properties').first<number>('rules_version')
	if (!rules_version) throw new Error("Couldn't read the Ontology's complex concept rules version.")
	return rules_version
}

// `IS NOT` rather than `<>` so a verse that was never marked (NULL) counts as waiting
async function find_verses_to_update({ db_source, rules_version, limit }: { db_source: D1DatabaseSession, rules_version: number, limit: number }): Promise<VerseToRecord[]> {
	if (limit <= 0) return []

	const { results } = await db_source.prepare(`
		SELECT type, id_primary, id_secondary, id_tertiary, semantic_encoding
		FROM Sources
		WHERE examples_rules_version IS NOT ?
		LIMIT ?
	`).bind(rules_version, limit).all<VerseToRecord>()
	return results
}

async function count_verses_to_update({ db_source, rules_version }: { db_source: D1DatabaseSession, rules_version: number }): Promise<number> {
	const waiting = await db_source.prepare('SELECT COUNT(*) AS waiting FROM Sources WHERE examples_rules_version IS NOT ?')
		.bind(rules_version).first<number>('waiting')
	return waiting ?? 0
}

// TBTA only offers a newer version, so without one, someone who already has this text wouldn't get the new examples.
async function bump_patch_version(db_source: D1DatabaseSession): Promise<void> {
	const version = await get_next_version(db_source)
	await db_source.prepare('UPDATE Version SET version = ?').bind(version).run()
}

/** How often each concept occurs across every source text. The Ontology can't join across the Sources databases. */
async function count_occurrences(env: ExamplesUpdateEnv): Promise<ConceptOccurrences[]> {
	const counts_by_text = await Promise.all(SOURCE_TEXTS.map(async text => {
		const { results } = await open_sources_db({ env, text }).prepare(`
			SELECT concept_stem AS stem, concept_sense AS sense, concept_part_of_speech AS part_of_speech, COUNT(*) AS occurrences
			FROM Exhaustive_Examples
			GROUP BY concept_stem, concept_sense, concept_part_of_speech
		`).all<ConceptOccurrences>()
		return results
	}))

	const counts_by_concept = Map.groupBy(counts_by_text.flat(), format_concept_key)
	return [...counts_by_concept.values()].map(counts => {
		const { stem, sense, part_of_speech } = counts[0]
		return { stem, sense, part_of_speech, occurrences: counts.reduce((total, { occurrences }) => total + occurrences, 0) }
	})
}

/** The Ontology sets the occurrences of every concept it is sent, and resets those it isn't sent to 0. */
async function recalculate_ontology_occurrences({ ontology_api_host, scheduler_token, occurrences }: {
	ontology_api_host: string
	scheduler_token: string
	occurrences: ConceptOccurrences[]
}): Promise<void> {
	const response = await fetch(`${ontology_api_host}/scheduled/occurrences`, {
		method: 'POST',
		headers: { 'authorization': `Bearer ${scheduler_token}`, 'content-type': 'application/json' },
		body: JSON.stringify({ occurrences }),
	})
	if (!response.ok) throw new Error(`The Ontology refused the recalculated occurrences (${response.status}): ${await response.text()}`)
}
