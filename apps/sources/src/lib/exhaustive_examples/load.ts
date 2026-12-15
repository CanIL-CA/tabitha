import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { primary_id_index } from '@tabitha/domain/source'
import { generate_verse_text, type GeneratorBinding } from '#lib/generation/generator.ts'
import { verse_generation } from '#lib/generation/verse_generation.ts'
import { format_reference } from '@tabitha/domain/format'
import { find_word_context, encoding_warnings, type ContextArgumentEntry } from './example_context'
import { load_source_feature_map } from '#lib/encoding/features.ts'
import { transform_semantic_encoding, transform_target_encoding } from '#lib/encoding/semantic_encoding.ts'
import { get_source_data } from '#lib/data/read.ts'
import { format_concept_key, format_concept_sense, parse_concept_key } from '@tabitha/domain/ontology'
import type { FeatureMap } from '#lib/types.js'
import type { ConceptKey, Reference, EncodingEntity } from '@tabitha/types'

type ConceptCount = ConceptKey & { occurrences: number }

type GenerateComplexEncoding = (options: { reference: Reference, semantic_encoding: string }) => Promise<string>

/**
 * @param generator runs each verse through generation until right after the Complex Concept Insertion rules
 * @returns warnings about malformed encodings found in the verses
 */
export async function record_occurrences({ db_ontology, db_source, references, generator }: {
	db_ontology: D1DatabaseSession
	db_source: D1DatabaseSession
	references: Reference[]
	generator: GeneratorBinding
}): Promise<string[]> {
	const generate_complex_encoding: GenerateComplexEncoding = async ({ reference, semantic_encoding }) => {
		const generation = verse_generation({ reference, encoding: semantic_encoding })
		if ('error' in generation) throw new Error(`Cannot generate ${format_reference(reference)}: ${generation.error}`)

		const { status, body } = await generate_verse_text({ generator, ...generation.job, audience: 1, segment: 'complex_concept_insertion' })
		if (body.text === undefined) throw new Error(`Generating ${format_reference(reference)} failed (${status}): ${body.error}`)
		return body.text
	}

	const feature_map = await load_source_feature_map(db_ontology)
	const complex_concepts = await load_complex_concepts(db_ontology)

	const warnings: string[] = []
	for (const reference of references) {
		warnings.push(...await record_occurrence({ db_ontology, db_source, reference, generate_complex_encoding, feature_map, complex_concepts }))
	}
	return warnings
}

async function load_complex_concepts(db_ontology: D1DatabaseSession): Promise<Set<string>> {
	const { results } = await db_ontology.prepare(`
		SELECT stem, sense, part_of_speech
		FROM Concepts
		WHERE level IN (2, 3)
	`).all<ConceptKey>()
	return new Set(results.map(format_concept_key))
}

async function record_occurrence({ db_ontology, db_source, reference, generate_complex_encoding, feature_map, complex_concepts }: {
	db_ontology: D1DatabaseSession
	db_source: D1DatabaseSession
	reference: Reference
	generate_complex_encoding: GenerateComplexEncoding
	feature_map: FeatureMap
	complex_concepts: Set<string>
}): Promise<string[]> {
	const { base_entities, complex_entities } = await load_verse_entities({ db_source, reference, generate_complex_encoding, feature_map })
	const contexts = find_verse_contexts({ base_entities, complex_entities, complex_concepts })
	await save_examples({ db_ontology, reference, contexts })

	const warnings = encoding_warnings.map(message => `${format_reference(reference)}: ${message}`)
	encoding_warnings.length = 0
	return warnings
}

/** Reads the verse's encoding, generates its complex version, and decodes both. */
async function load_verse_entities({ db_source, reference, generate_complex_encoding, feature_map }: {
	db_source: D1DatabaseSession
	reference: Reference
	generate_complex_encoding: GenerateComplexEncoding
	feature_map: FeatureMap
}): Promise<{ base_entities: EncodingEntity[], complex_entities: EncodingEntity[] }> {
	const base_encoding = (await get_source_data({ db: db_source, ...reference }))?.semantic_encoding ?? ''
	const complex_encoding = base_encoding ? await generate_complex_encoding({ reference, semantic_encoding: base_encoding }) : ''

	return {
		base_entities: await transform_semantic_encoding({ semantic_encoding: base_encoding, feature_map }),
		complex_entities: await transform_target_encoding({ semantic_encoding: complex_encoding, feature_map }),
	}
}

/** The contexts to record for a verse: every base occurrence, plus the occurrences that only exist after complex concepts are explicated. */
function find_verse_contexts({ base_entities, complex_entities, complex_concepts }: {
	base_entities: EncodingEntity[]
	complex_entities: EncodingEntity[]
	complex_concepts: Set<string>
}): ContextArgumentEntry[] {
	const is_complex = (concept: ConceptKey) => complex_concepts.has(format_concept_key(concept))
	const find_contexts = (source_entities: EncodingEntity[]) => source_entities
		.flatMap((_, entity_index) => find_word_context({ entity_index, source_entities, is_complex }))

	return merge_base_and_complex_contexts({
		base: find_contexts(base_entities),
		complex: find_contexts(complex_entities),
		is_complex,
	})
}

/** Replaces the verse's examples and adjusts each affected concept's occurrences, in a single transaction. */
export async function save_examples({ db_ontology, reference, contexts }: {
	db_ontology: D1DatabaseSession
	reference: Reference
	contexts: ContextArgumentEntry[]
}): Promise<void> {
	const ref_id_primary = primary_id_index(reference)
	if (ref_id_primary === -1) throw new Error(`${reference.type} ${reference.id_primary} has no id in SOURCE_PRIMARY_IDS_BY_INDEX`)

	const { type, id_secondary, id_tertiary } = reference
	const previous_counts = await db_ontology.prepare(`
		SELECT concept_stem AS stem, concept_sense AS sense, concept_part_of_speech AS part_of_speech, COUNT(*) AS occurrences
		FROM Exhaustive_Examples
		WHERE ref_type = ? AND ref_id_primary = ? AND ref_id_secondary = ? AND ref_id_tertiary = ?
		GROUP BY concept_stem, concept_sense, concept_part_of_speech
	`).bind(type, ref_id_primary, id_secondary, id_tertiary).all<ConceptCount>()

	const delete_previous = db_ontology.prepare(`
		DELETE FROM Exhaustive_Examples
		WHERE ref_type = ? AND ref_id_primary = ? AND ref_id_secondary = ? AND ref_id_tertiary = ?
	`).bind(type, ref_id_primary, id_secondary, id_tertiary)

	const insert_example = db_ontology.prepare(`
		INSERT INTO Exhaustive_Examples (concept_stem, concept_sense, concept_part_of_speech, ref_type, ref_id_primary, ref_id_secondary, ref_id_tertiary, context_json)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`)
	const insert_examples = contexts.map(([{ stem, sense, part_of_speech }, context]) =>
		insert_example.bind(stem, sense, part_of_speech, type, ref_id_primary, id_secondary, id_tertiary, JSON.stringify(context)))

	const update_occurrence = db_ontology.prepare(`
		UPDATE Concepts SET occurrences = occurrences + ?
		WHERE stem = ? AND sense = ? AND part_of_speech = ?
	`)
	const update_occurrences = calculate_occurrence_changes({ previous: previous_counts.results, contexts })
		.map(({ stem, sense, part_of_speech, occurrences }) => update_occurrence.bind(occurrences, stem, sense, part_of_speech))

	// D1 runs a batch as a single transaction
	await db_ontology.batch([delete_previous, ...insert_examples, ...update_occurrences])
}

/** The change in each concept's occurrence count from replacing the previous examples with the new contexts. Unchanged counts are omitted. */
export function calculate_occurrence_changes({ previous, contexts }: { previous: ConceptCount[], contexts: ContextArgumentEntry[] }): ConceptCount[] {
	const removed = previous.map(({ occurrences, ...concept }) => ({ concept, change: -occurrences }))
	const added = contexts.map(([concept]) => ({ concept, change: 1 }))

	const changes_by_concept = Map.groupBy([...removed, ...added], ({ concept }) => format_concept_key(concept))
	return [...changes_by_concept.values()]
		.map(changes => {
			const { stem, sense, part_of_speech } = changes[0].concept
			return { stem, sense, part_of_speech, occurrences: changes.reduce((total, { change }) => total + change, 0) }
		})
		.filter(({ occurrences }) => occurrences !== 0)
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
