import { format_concept_key } from '@tabitha/domain/ontology'

// Only what names the concept, so that any concept can be used, including a function word
type ConceptParts = { stem: string; sense: string; part_of_speech: string }

/** The page to edit the concept's curated example at the index, among its examples */
export function edit_curated_example_url({ concept, index }: { concept: ConceptParts; index: number }): string {
	return `/protected/concept/curated_example?concept=${encodeURIComponent(format_concept_key(concept))}&replaces=${index}`
}
