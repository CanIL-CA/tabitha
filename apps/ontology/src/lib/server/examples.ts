import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { parse_concept_sense } from '@tabitha/domain/ontology'
import { find_source_text, primary_id_name, SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import type { ConceptExample } from '@tabitha/types'

type DbRowExample = {
	ref_id_primary: number
	ref_id_secondary: number
	ref_id_tertiary: number
	context_json: string
}

/**
 * A concept's examples, read from each source text's own database
 * (docs/decisions/0031-ontology-reads-examples-from-sources.md). The concept is case-sensitive.
 */
export async function get_examples({ source_db, concept, part_of_speech, source }: {
	source_db: (text: SourceText) => D1DatabaseSession
	concept: string
	part_of_speech: string
	source: string
}): Promise<ConceptExample[]> {
	const parsed_concept = parse_concept_sense(concept)
	const stem = parsed_concept ? parsed_concept.stem : concept
	const sense = parsed_concept ? parsed_concept.sense : 'A'

	const examples_by_text = await Promise.all(texts_to_read({ source }).map(async text => {
		const { results } = await source_db(text).prepare(`
			SELECT ref_id_primary, ref_id_secondary, ref_id_tertiary, context_json
			FROM Exhaustive_Examples
			WHERE concept_stem = ? AND concept_sense = ? AND concept_part_of_speech = ?
		`).bind(stem, sense, part_of_speech).all<DbRowExample>()
		return results.flatMap(row => to_example({ text, row }))
	}))
	return examples_by_text.flat()
}

/** Every text when no source is given, and none for a source that isn't a text */
function texts_to_read({ source }: { source: string }): readonly SourceText[] {
	if (!source) return SOURCE_TEXTS
	const text = find_source_text(source)
	return text ? [text] : []
}

function to_example({ text, row: { ref_id_primary, ref_id_secondary, ref_id_tertiary, context_json } }: {
	text: SourceText
	row: DbRowExample
}): ConceptExample[] {
	const id_primary = primary_id_name({ type: text, index: ref_id_primary })
	if (!id_primary) return []

	return [{
		reference: {
			type: text,
			id_primary,
			id_secondary: ref_id_secondary,
			id_tertiary: ref_id_tertiary,
		},
		context: JSON.parse(context_json),
		book_status: 'Ready to Translate', // the route replaces it with the book's status from Sources
	}]
}
