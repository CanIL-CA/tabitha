import type { D1DatabaseSession, D1PreparedStatement } from '@cloudflare/workers-types'
import { primary_id_index } from '@tabitha/domain/source'
import { generate_verse_texts, type BatchJob, type BatchResult, type GeneratorBinding } from '#lib/generation/generator.ts'
import { verse_generation } from '#lib/generation/verse_generation.ts'
import { format_reference } from '@tabitha/domain/format'
import { find_word_context, encoding_warnings, type ContextArgumentEntry } from './example_context'
import { load_source_feature_map } from '#lib/encoding/features.ts'
import { transform_semantic_encoding, transform_target_encoding } from '#lib/encoding/semantic_encoding.ts'
import { format_concept_key, format_concept_sense, parse_concept_key } from '@tabitha/domain/ontology'
import type { FeatureMap } from '#lib/types.js'
import type { ConceptKey, Reference, EncodingEntity } from '@tabitha/types'

export type VerseToRecord = Reference & { semantic_encoding: string }

export type RecordedOccurrences = {
	/** malformed encodings found in the verses */
	warnings: string[]
	/** verses the generator couldn't run, recorded from their own encoding alone */
	failures: string[]
}

// Each batch is a single subrequest, so the examples of many verses are written together. They are still
// written as they are found, so a failure part way through a run only loses the verses since the last write.
const MAX_STATEMENTS_PER_BATCH = 500

// Each call is one of the 32 Workers a request may reach (the generator's own batch limit is 100).
const GENERATION_BATCH_SIZE = 50

/**
 * Rebuilds the verses' examples and marks each one as built with `rules_version`, in the same D1 batch.
 * The mark only applies while the verse's encoding is still the one the examples were built from, so a
 * verse edited during the run stays out of date and the next run rebuilds it.
 * @param generator runs each verse through generation until right after the Complex Concept Insertion rules
 * @param rules_version the Ontology's ComplexConceptInsertionRulesVersion; the generator has to apply the same
 */
export async function record_occurrences({ db_ontology, db_source, verses, generator, rules_version }: {
	db_ontology: D1DatabaseSession
	db_source: D1DatabaseSession
	verses: VerseToRecord[]
	generator: GeneratorBinding
	rules_version: number
}): Promise<RecordedOccurrences> {
	const feature_map = await load_source_feature_map(db_ontology)
	const complex_concepts = await load_complex_concepts(db_ontology)
	const is_complex = (concept: ConceptKey) => complex_concepts.has(format_concept_key(concept))

	const warnings: string[] = []
	const failures: string[] = []
	let pending_statements: D1PreparedStatement[] = []
	for (let start = 0; start < verses.length; start += GENERATION_BATCH_SIZE) {
		const batch = verses.slice(start, start + GENERATION_BATCH_SIZE)
		const complex_encodings = await generate_complex_encodings({ generator, verses: batch, rules_version })

		for (const [index, verse] of batch.entries()) {
			const complex_encoding = complex_encodings[index]
			if ('error' in complex_encoding) failures.push(`${format_reference(verse)}: ${complex_encoding.error}`)

			const { base_entities, complex_entities } = await load_verse_entities({
				verse,
				complex_encoding: 'text' in complex_encoding ? complex_encoding.text : '',
				feature_map,
			})
			const contexts = find_verse_contexts({ base_entities, complex_entities, is_complex })
			const verse_statements = [
				...create_example_statements({ db_source, reference: verse, contexts }),
				create_mark_statement({ db_source, verse, rules_version }),
			]
			warnings.push(...take_encoding_warnings(verse))

			// A verse's statements are never split across batches, so a verse that doesn't fit goes in the next one
			const would_exceed_max = pending_statements.length + verse_statements.length > MAX_STATEMENTS_PER_BATCH
			if (would_exceed_max && pending_statements.length > 0) {
				await db_source.batch(pending_statements)
				pending_statements = []
			}
			pending_statements.push(...verse_statements)
		}
	}
	if (pending_statements.length > 0) await db_source.batch(pending_statements)
	return { warnings, failures }
}

/**
 * One generator call for the verses, in their order. A verse without an encoding has no complex version
 * to generate. Throws before anything is written when the generator applies other rules than the Ontology
 * names, since its examples would then be marked with a version they weren't built with.
 */
async function generate_complex_encodings({ generator, verses, rules_version }: {
	generator: GeneratorBinding
	verses: VerseToRecord[]
	rules_version: number
}): Promise<BatchResult[]> {
	const jobs: BatchJob[] = []
	const results: (BatchResult | number)[] = verses.map(verse => {
		if (!verse.semantic_encoding) return { text: '' }

		const generation = verse_generation({ reference: verse, encoding: verse.semantic_encoding })
		if ('error' in generation) return { error: generation.error }

		jobs.push({ ...generation.job, audience: 2, segment: 'complex_concept_insertion' })
		return jobs.length - 1
	})
	if (jobs.length === 0) return results as BatchResult[]

	const generated = await generate_verse_texts({ generator, jobs })
	if (generated.rules_version !== rules_version) {
		throw new Error(`The generator applies complex concept insertion rules ${generated.rules_version}, but the Ontology's are ${rules_version}. No examples were rebuilt: move the generator to an Ontology with these rules (apps/generator/scripts/engine_source.ts).`)
	}
	return results.map(result => typeof result === 'number' ? generated.results[result] : result)
}

function create_mark_statement({ db_source, verse, rules_version }: {
	db_source: D1DatabaseSession
	verse: VerseToRecord
	rules_version: number
}): D1PreparedStatement {
	const { type, id_primary, id_secondary, id_tertiary, semantic_encoding } = verse
	return db_source.prepare(`
		UPDATE Sources
		SET examples_rules_version = ?
		WHERE type = ? AND id_primary = ? AND id_secondary = ? AND id_tertiary = ? AND semantic_encoding = ?
	`).bind(rules_version, type, id_primary, id_secondary, id_tertiary, semantic_encoding)
}

async function load_complex_concepts(db_ontology: D1DatabaseSession): Promise<Set<string>> {
	const { results } = await db_ontology.prepare(`
		SELECT stem, sense, part_of_speech
		FROM Concepts
		WHERE level IN (2, 3)
	`).all<ConceptKey>()
	return new Set(results.map(format_concept_key))
}

function take_encoding_warnings(reference: Reference): string[] {
	const warnings = encoding_warnings.map(message => `${format_reference(reference)}: ${message}`)
	encoding_warnings.length = 0
	return warnings
}

/** Decodes the verse's own encoding and its generated complex version. */
async function load_verse_entities({ verse, complex_encoding, feature_map }: {
	verse: VerseToRecord
	complex_encoding: string
	feature_map: FeatureMap
}): Promise<{ base_entities: EncodingEntity[], complex_entities: EncodingEntity[] }> {
	return {
		base_entities: await transform_semantic_encoding({ semantic_encoding: verse.semantic_encoding, feature_map }),
		complex_entities: await transform_target_encoding({ semantic_encoding: complex_encoding, feature_map }),
	}
}

/** The contexts to record for a verse: every base occurrence, plus the occurrences that only exist after complex concepts are explicated. */
function find_verse_contexts({ base_entities, complex_entities, is_complex }: {
	base_entities: EncodingEntity[]
	complex_entities: EncodingEntity[]
	is_complex: (c: ConceptKey) => boolean
}): ContextArgumentEntry[] {
	const find_contexts = (source_entities: EncodingEntity[]) => source_entities
		.flatMap((_, entity_index) => find_word_context({ entity_index, source_entities, is_complex }))

	return merge_base_and_complex_contexts({
		base: find_contexts(base_entities),
		complex: find_contexts(complex_entities),
		is_complex,
	})
}

/** The statements that replace the verse's examples. They must run in the same batch, so the verse is never left half replaced. */
export function create_example_statements({ db_source, reference, contexts }: {
	db_source: D1DatabaseSession
	reference: Reference
	contexts: ContextArgumentEntry[]
}): D1PreparedStatement[] {
	const ref_id_primary = primary_id_index(reference)
	if (ref_id_primary === -1) throw new Error(`${reference.type} ${reference.id_primary} has no id in SOURCE_PRIMARY_IDS_BY_INDEX`)

	const { id_secondary, id_tertiary } = reference

	const delete_previous = db_source.prepare(`
		DELETE FROM Exhaustive_Examples
		WHERE ref_id_primary = ? AND ref_id_secondary = ? AND ref_id_tertiary = ?
	`).bind(ref_id_primary, id_secondary, id_tertiary)

	const insert_example = db_source.prepare(`
		INSERT INTO Exhaustive_Examples (concept_stem, concept_sense, concept_part_of_speech, ref_id_primary, ref_id_secondary, ref_id_tertiary, context_json)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`)
	const insert_examples = contexts.map(([{ stem, sense, part_of_speech }, context]) =>
		insert_example.bind(stem, sense, part_of_speech, ref_id_primary, id_secondary, id_tertiary, JSON.stringify(context)))

	return [delete_previous, ...insert_examples]
}

export function merge_base_and_complex_contexts({ base, complex, is_complex }: { base: ContextArgumentEntry[], complex: ContextArgumentEntry[], is_complex: (c: ConceptKey) => boolean }) {
	function normalize_complex_contexts_for_comparison(contexts: ContextArgumentEntry[]): [ConceptKey, string][] {
		return contexts
			.filter(([concept]) => is_complex(concept))
			.map(([concept, context]) => [
				concept,
				JSON.stringify(context)
					// remove the Pairing and Complex Handling values for comparison purposes
					.replaceAll(/,\s*"(Pairing|Complex Handling)":\s*".*?"/g, '')
					// remove the simple word of any pairing found so we're only comparing the complex word
					.replaceAll(/"[^"]*?[/\\]/g, '"'),
			])
	}
	const normalized_complex_contexts = normalize_complex_contexts_for_comparison(complex)
	const normalized_base_contexts = normalize_complex_contexts_for_comparison(base)

	// This isn't a perfect solution because there may be multiple occurrences with the same context, and it (rarely) may also falsely identify an unmatched context.
	function contexts_equal({ complex_entry: [c1, json1], base_entry: [c2, json2] }: {
		complex_entry: [ConceptKey, string]
		base_entry: [ConceptKey, string]
	}): boolean {
		return c1.stem === c2.stem && c1.sense === c2.sense && c1.part_of_speech === c2.part_of_speech && json1 === json2
	}
	const unmatched_complex = normalized_complex_contexts.filter(complex_entry => !normalized_base_contexts.some(base_entry => contexts_equal({ complex_entry, base_entry })))
	const unmatched_base = normalized_base_contexts.filter(base_entry => !normalized_complex_contexts.some(complex_entry => contexts_equal({ complex_entry, base_entry })))

	// Check for any redundant occurrences due to other explicated concepts.
	// eg. 'God blessed the seventh day' -> 'God blessed the Sabbath'
	// 	Here 'Sabbath' was explicated, causing the context for 'bless' to differ from the base context.
	// 	We only want to record the base occurrence for 'bless'.
	// 	Each occurrence of 'Sabbath' will still be recorded.
	const grouped_unmatched_complex = Map.groupBy(unmatched_complex, ([concept]) => format_concept_key(concept))
	const grouped_unmatched_base = Map.groupBy(unmatched_base, ([concept]) => format_concept_key(concept))
	function context_is_unique([concept, context]: [ConceptKey, string]): boolean {
		const key = format_concept_key(concept)
		const unmatched_complex_for_concept = grouped_unmatched_complex.get(key) || []
		const unmatched_base_for_concept = grouped_unmatched_base.get(key) || []

		// If there are different number of unmatched contexts in the base and complex versions for this concept,
		// 	then it is likely the complex occurrences are not redundant
		if (unmatched_complex_for_concept.length !== unmatched_base_for_concept.length) {
			return true
		}
		// If any of the other explicated concepts are present in this context, then this occurrence is likely redundant
		const other_unmatched_complex_concepts = [...grouped_unmatched_complex.keys()].filter(k => k !== key)
			.map(parse_concept_key).map(concept => format_concept_sense(concept!))
		return !other_unmatched_complex_concepts.some(c => context.includes(`"${c}"`))
		// There may still be a rare case where a redundant occurrence is recorded, but this will catch most cases.
	}

	const explicated_contexts = unmatched_complex.filter(context_is_unique)
		.map(([concept, context]) => [concept, { ...JSON.parse(context), 'Complex Handling': 'Explication' }] as ContextArgumentEntry)

	return [...base, ...explicated_contexts]
}
