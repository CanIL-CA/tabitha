import type { ValidationIssue } from './validation/issues'
import type { PageSourceEntity } from '#lib/types.js'
import type { Reference } from '@tabitha/types'
import { curated_example_url } from '@tabitha/domain/urls'

type CuratedExampleLinkOptions = {
	issue: ValidationIssue
	source_entities: PageSourceEntity[]
	reference: Reference
	ontology_host: string
}

/**
 * Where the ontology makes a curated example that shows the concept of a case frame issue, from the word in this verse.
 * The ontology reads the verse as it is saved, so this is only right while the verse is as it was loaded.
 * It does not handle a word's pairing concept, so there is no link when the issue is about that.
 */
export function build_curated_example_link({ issue, source_entities, reference, ontology_host }: CuratedExampleLinkOptions): string | undefined {
	if (issue.check !== 'case_frame') return undefined

	const entity_id = issue.reason === 'no_categories' ? issue.entity_ids[0] : issue.entity_id
	const { stem, sense, part_of_speech } = issue.concept
	const word_concept = source_entities[entity_id]?.concept
	const is_word_concept = word_concept?.stem === stem && word_concept.sense === sense && word_concept.part_of_speech === part_of_speech
	if (!is_word_concept) return undefined

	return curated_example_url({ base_url: ontology_host, concept: issue.concept, reference, entity_id })
}
