import { format_concept_sense } from '@tabitha/domain/ontology'

/** A concept as people read it, e.g. "love-A (Verb)" or "fellowship (Noun)" for a term without a sense */
export function format_concept(concept: { stem: string; sense: string; part_of_speech: string }): string {
	return `${concept.sense ? format_concept_sense(concept) : concept.stem} (${concept.part_of_speech})`
}
