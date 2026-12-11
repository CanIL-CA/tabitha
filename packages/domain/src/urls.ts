import type { Reference, ConceptKey, ConceptSearchFilter } from '@tabitha/types'
import { format_concept_key } from './ontology'

/**
 * Links to pages and endpoints one app shares with another. Each takes the `base_url` of the app it
 * points at, or `''` for a link from within that app.
 */

type OntologySearch = Partial<ConceptSearchFilter> & Pick<ConceptSearchFilter, 'q'> & {
	base_url: string
}

/**
 * A verse in sources: its page, or its data when `base_url` is an API's.
 *
 * @example
 * source_url({ base_url: 'https://sources.tabitha.bible', reference }) -> "https://sources.tabitha.bible/Bible/Exodus/2/3"
 */
export function source_url({ base_url, reference: { type, id_primary, id_secondary, id_tertiary } }: { base_url: string; reference: Reference }): string {
	return `${base_url}/${type}/${id_primary}/${id_secondary}/${id_tertiary}`
}

/**
 * The ontology's search page, showing the results for `q`. An empty `q` is the search page with no
 * search, so its filters are left off too.
 *
 * @example
 * ontology_search_url({ base_url: '', q: 'love', category: 'Verb' }) -> "/?q=love&category=Verb"
 */
export function ontology_search_url({ base_url, q, category, scope }: OntologySearch): string {
	if (!q) return `${base_url}/`

	const params = new URLSearchParams({ q })
	if (category) params.set('category', category)
	if (scope) params.set('scope', scope)
	return `${base_url}/?${params}`
}

/**
 * The ontology's page for making a curated example of the concept from a verse that uses it.
 * `entity_id` picks out the word in the verse, when the verse uses the concept more than once.
 *
 * @example
 * curated_example_url({ base_url: '', concept, reference }) -> "/protected/concept/curated_example?concept=give-A-Verb&reference=Bible%2FExodus%2F2%2F3"
 */
export function curated_example_url({ base_url, concept, reference: { type, id_primary, id_secondary, id_tertiary }, entity_id }: { base_url: string; concept: ConceptKey; reference: Reference; entity_id?: number }): string {
	const params = new URLSearchParams({
		concept: format_concept_key(concept),
		reference: [type, id_primary, id_secondary, id_tertiary].join('/'),
	})
	if (entity_id !== undefined) params.set('entity', String(entity_id))
	return `${base_url}/protected/concept/curated_example?${params}`
}
