import { structure_entities } from '#lib/encoding/structured.js'
import { DEFAULTS } from '#lib/edit/default_entities.js'
import type { ConceptKey, OntologyResult, PairingType } from '@tabitha/types'
import type { PageSourceEntity } from '#lib/types.js'

export type Features = Record<string, string>

export const to_features = (features: Features) => Object.entries(features).map(([name, value]) => ({ name, value }))

export const open_clause = (features: Features = {}): PageSourceEntity => ({
	...DEFAULTS.EMPTY, category: 'Clause', category_abbr: 'C', value: '{', features: to_features(features),
})
export const close_clause = (): PageSourceEntity => ({ ...DEFAULTS.EMPTY, value: '}' })
export const open_phrase = ({ category, features = {} }: { category: 'Noun Phrase' | 'Verb Phrase' | 'Adjective Phrase' | 'Adverb Phrase'; features?: Features }): PageSourceEntity => ({
	...DEFAULTS.EMPTY, category, category_abbr: 'P', value: '(', features: to_features(features),
})
export const close_phrase = (): PageSourceEntity => ({ ...DEFAULTS.EMPTY, value: ')' })

export const word = ({ category, concept, pairing_concept = null, pairing_type = null, noun_list_index = null, features = {} }: {
	category: 'Noun' | 'Verb' | 'Adjective' | 'Adverb' | 'Adposition' | 'Conjunction'
	concept: ConceptKey
	pairing_concept?: ConceptKey | null
	pairing_type?: PairingType | null
	noun_list_index?: string | null
	features?: Features
}): PageSourceEntity => ({
	...DEFAULTS.EMPTY, category, value: concept.stem, concept, pairing_concept, pairing_type, noun_list_index, features: to_features(features),
})

export const structured = (entities: PageSourceEntity[]): PageSourceEntity[] => {
	structure_entities(entities)
	return entities
}

export const concept = ({ stem, part_of_speech = 'Noun' }: { stem: string; part_of_speech?: ConceptKey['part_of_speech'] }): ConceptKey => ({ stem, sense: 'A', part_of_speech })

export const sense = ({ concept, level = 0, categories = [] }: { concept: ConceptKey; level?: number; categories?: string[] }): OntologyResult => ({
	...concept, level, gloss: '', brief_gloss: '', categorization: '', categories, status: 'in ontology', how_to_hints: [],
})

export const clause_with = (features: Features): PageSourceEntity[] => [open_clause(features), close_clause()]

// Builds the 'always'/'sometimes'/'never' usage lines the ontology returns, with any position not listed being 'never'.
export const usage_categories = ({ count, frequencies }: { count: number; frequencies: Record<number, 'always' | 'sometimes'> }): string[] =>
	Array.from({ length: count }, (_, i) => `${frequencies[i] ?? 'never'} used in some way`)

export const noun_phrase = ({ stem, features = {}, noun_list_index = null }: { stem: string; features?: Features; noun_list_index?: string | null }): PageSourceEntity[] => [
	open_phrase({ category: 'Noun Phrase', features }),
	word({ category: 'Noun', concept: concept({ stem }), noun_list_index }),
	close_phrase(),
]
