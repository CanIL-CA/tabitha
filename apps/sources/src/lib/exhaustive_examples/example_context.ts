import { format_concept_sense, format_pairing } from '@tabitha/domain/ontology'
import type { EncodingEntity, ConceptKey, EncodingEntityCategory, FeatureName, FeatureValue, ContextArguments } from '@tabitha/types'

export type ContextArgumentEntry = [ConceptKey, ContextArguments]

type ContextArgumentFinder = (location: {
	entity_index: number
	source_entities: EncodingEntity[]
}) => ContextArguments

type FinderLookup = Partial<Record<EncodingEntityCategory, ContextArgumentFinder>>

type EntityCrawlerInit = {
	skip_phrases?: boolean
	skip_clauses?: boolean
	break_condition?: (entity: EncodingEntity) => boolean
}
type EntityCrawlerNext = (start_index: number, source_entities: EncodingEntity[]) => number

type EntityFilter = (entity: EncodingEntity) => boolean

type ArgumentInfo = {
	filter: EntityFilter
	key: (index: number) => string
	value: (index: number) => string
}

const SIMPLIFIED_FEATURE_VALUE_MAP: Record<string, string> = {
	'Most Agent-like': 'Agent',
	'Most Patient-like': 'Patient',
	'Not Applicable': 'Oblique',
	'Patient (Object Complement)': 'Propositional Patient',
	'Agent (Subject Complement)': 'Propositional Agent',
	'Attributive Patient (Adjectival Object Complement)': 'Attributive Patient',
}

// Warnings raised while walking a single verse's entities. These have no reference info of their
// own (the functions below are deep in the call stack and don't carry a SourceReference), so the
// caller in load.ts drains this after each verse and tags the messages with that verse's reference.
export const encoding_warnings: string[] = []

const context_argument_finder: FinderLookup = {
	Noun: find_noun_context,
	Verb: find_verb_context,
	Adjective: find_adjective_context,
	Adverb: find_adverb_context,
	Adposition: find_adposition_context,
}

export function find_word_context({ entity_index, source_entities, is_complex }: {
	entity_index: number
	source_entities: EncodingEntity[]
	is_complex: (c: ConceptKey) => boolean
}): ContextArgumentEntry[] {
	const entity = source_entities[entity_index]
	if (!entity.concept) {
		return []
	}

	const context_args = context_argument_finder[entity.category]?.({ entity_index, source_entities }) ?? {}
	if (entity.pairing_concept) {
		// A pairing will have the same context as the main concept.
		// Add a context argument to indicate the word each half is paired with.
		return [
			[entity.concept, {
				...context_args,
				'Pairing': format_concept_sense(entity.pairing_concept),
				// a complex word here is a mistake, but we should still document it if it occurs
				...is_complex(entity.concept) ? { 'Complex Handling': 'None' } : {},
			}],
			[entity.pairing_concept, {
				...context_args,
				'Pairing': format_concept_sense(entity.concept),
				// not all pairings are complex pairings (eg. dynamic\literal and metric/biblical units)
				...is_complex(entity.pairing_concept) ? { 'Complex Handling': 'Pairing' } : {},
			}],
		]

	} else if (is_complex(entity.concept)) {
		return [[entity.concept, {
			...context_args,
			'Complex Handling': is_in_complex_alternate({ entity_index, source_entities }) ? 'Complex Alternate' : 'None',
		}]]

	} else {
		return [[entity.concept, context_args]]
	}
}

function find_noun_context({ entity_index, source_entities }: {
	entity_index: number
	source_entities: EncodingEntity[]
}): ContextArguments {
	const np_index = find_containing_phrase({ index: entity_index, source_entities })

	if (np_index === -1) {
		throw new Error('Invalid semantic encoding - Noun not in a phrase')
	}

	const context_arguments = get_outer_context({ phrase_index: np_index, source_entities, outer_label: 'Outer' })

	context_arguments['Role'] = context_arguments['Verb']
		? get_feature_value({ entity: source_entities[np_index], feature: 'Semantic Role' })
		: 'No Role'

	const adp_index = find_entity_before({
		entity_filter: (entity: EncodingEntity) => entity.category === 'Adposition',
		skip_phrases: true,
		break_condition: is_opening_phrase,
	})(entity_index, source_entities)

	if (adp_index !== -1) {
		context_arguments['Adposition'] = format_concept(source_entities[adp_index])
	}

	return context_arguments
}

function find_verb_context({ entity_index, source_entities }: {
	entity_index: number
	source_entities: EncodingEntity[]
}): ContextArguments {
	const arguments_finder = find_arguments([
		{
			filter: (entity: EncodingEntity) => is_phrase({ entity, label: 'Noun Phrase' }) && !has_feature({ entity, feature: 'Semantic Role', value: 'Oblique' }),
			key: (index: number) => get_feature_value({ entity: source_entities[index], feature: 'Semantic Role' }),
			value: (index: number) => format_concept(get_head_word({ phrase_index: index, source_entities })),
		},
		{
			filter: (entity: EncodingEntity) => is_phrase({ entity, label: 'Adjective Phrase' }) && has_feature({ entity, feature: 'Usage', value: 'Predicative' }),
			key: () => 'Predicate Adjective',
			value: (index: number) => format_concept(get_head_word({ phrase_index: index, source_entities })),
		},
		{
			filter: (entity: EncodingEntity) => is_opening_sub_clause(entity)
				&& has_features({ entity, feature: 'Type', values: ['Propositional Patient', 'Propositional Agent'] }),
			key: (index: number) => get_feature_value({ entity: source_entities[index], feature: 'Type' }),
			value: (index: number) => format_clause({ clause_index: index, source_entities }),
		},
	])

	const clause_index = find_containing_clause({ index: entity_index, source_entities })
	if (clause_index === -1) {
		throw new Error('Invalid semantic encoding - no containing clause')
	}

	return {
		'Topic NP': get_feature_value({ entity: source_entities[clause_index], feature: 'Topic NP' }),
		'Polarity': get_feature_value({ entity: source_entities[entity_index], feature: 'Polarity' }),
		...arguments_finder({ entity_index: clause_index, source_entities }),
	}
}

function find_adjective_context({ entity_index, source_entities }: {
	entity_index: number
	source_entities: EncodingEntity[]
}): ContextArguments {
	const adjp_index = find_containing_phrase({ index: entity_index, source_entities })

	if (adjp_index === -1) {
		throw new Error('Invalid semantic encoding - Adjective not in a phrase')
	}

	const arguments_finder = find_arguments([
		{
			filter: (entity: EncodingEntity) => is_phrase({ entity, label: 'Noun Phrase' }),
			key: () => 'Patient Noun',
			value: (index: number) => format_concept(get_head_word({ phrase_index: index, source_entities })),
		},
		{
			filter: (entity: EncodingEntity) => is_opening_sub_clause(entity) && has_feature({ entity, feature: 'Type', value: 'Attributive Patient' }),
			key: () => 'Patient Clause',
			value: (index: number) => format_clause({ clause_index: index, source_entities }),
		},
	])

	const outer_context = get_outer_context({ phrase_index: adjp_index, source_entities, outer_label: 'Modified' })

	// if predicative, also get the agent NP
	if ('Verb' in outer_context) {
		const agent_np_index = find_entity_before({
			entity_filter: (entity: EncodingEntity) => is_phrase({ entity, label: 'Noun Phrase' }) && has_feature({ entity, feature: 'Semantic Role', value: 'Agent' }),
			skip_clauses: true,
			break_condition: is_opening_any_clause,
		})(adjp_index, source_entities)

		if (agent_np_index !== -1) {
			outer_context['Agent'] = format_concept(get_head_word({ phrase_index: agent_np_index, source_entities }))
		}
	}

	return {
		'Degree': get_feature_value({ entity: source_entities[entity_index], feature: 'Degree' }),
		'Usage': get_feature_value({ entity: source_entities[adjp_index], feature: 'Usage' }),
		...outer_context,
		...arguments_finder({ entity_index: adjp_index, source_entities }),
	}
}

function find_adverb_context({ entity_index, source_entities }: {
	entity_index: number
	source_entities: EncodingEntity[]
}): ContextArguments {
	const advp_index = find_containing_phrase({ index: entity_index, source_entities })

	return {
		'Degree': get_feature_value({ entity: source_entities[entity_index], feature: 'Degree' }),
		...get_outer_context({ phrase_index: advp_index, source_entities, outer_label: 'Modified' }),
	}
}

function find_adposition_context({ entity_index, source_entities }: {
	entity_index: number
	source_entities: EncodingEntity[]
}): ContextArguments {
	const phrase_index = find_containing_phrase({ index: entity_index, source_entities })

	if (phrase_index === -1) {
		return {}	// no special arguments
	}

	const head_word = get_head_word({ phrase_index, source_entities })

	return {
		[head_word.category]: format_concept(head_word),
		...get_outer_context({ phrase_index, source_entities, outer_label: 'Outer' }),
	}
}

function is_in_complex_alternate({ entity_index, source_entities }: {
	entity_index: number
	source_entities: EncodingEntity[]
}): boolean {
	// check if the concept is in a complex alternate
	let containing_clause = entity_index
	while (true) {
		containing_clause = find_containing_clause({ index: containing_clause, source_entities })
		if (containing_clause === -1) {
			return false
		}
		if (get_feature_value({ entity: source_entities[containing_clause], feature: 'Vocabulary Alternate' })?.includes('Complex')) {
			return true
		}
	}
}

function get_outer_context({ phrase_index, source_entities, outer_label }: {
	phrase_index: number
	source_entities: EncodingEntity[]
	outer_label: string
}): ContextArguments {
	const outer_phrase_index = find_containing_phrase({ index: phrase_index, source_entities })

	if (outer_phrase_index !== -1) {
		// This is a phrase within another phrase
		const outer_word = get_head_word({ phrase_index: outer_phrase_index, source_entities })

		return { [`${outer_label} ${outer_word.category}`]: format_concept(outer_word) }
	}

	const verb_index = find_verb({ index: phrase_index, source_entities })

	if (verb_index !== -1) {
		// this is a main phrase relating to the Verb
		return { 'Verb': format_concept(source_entities[verb_index]) }
	}

	return {}
}

function format_concept(entity: EncodingEntity) {
	if (!entity.concept) {
		return entity.value
	}
	// We should maintain the whole pairing as a context argument, as this better tracks how words are used.
	if (entity.pairing_concept && entity.pairing_type) {
		return format_pairing({ entity: { concept: entity.concept, pairing_concept: entity.pairing_concept, pairing_type: entity.pairing_type } })
	}
	return format_concept_sense(entity.concept)
}

function format_clause({ clause_index, source_entities }: {
	clause_index: number
	source_entities: EncodingEntity[]
}): string {
	const verb_index = find_verb({ index: clause_index + 1, source_entities })

	return `[${verb_index !== -1 ? format_concept(source_entities[verb_index]) : ''}]`
}

function find_containing_phrase({ index, source_entities }: {
	index: number
	source_entities: EncodingEntity[]
}): number {
	// skip_clauses must also be true in case of a relative clause in a NP
	return find_entity_before({ entity_filter: is_opening_phrase, skip_phrases: true, skip_clauses: true, break_condition: is_opening_any_clause })(index, source_entities)
}

function find_containing_clause({ index, source_entities }: {
	index: number
	source_entities: EncodingEntity[]
}): number {
	if (is_opening_main_clause(source_entities[index])) {
		// an opening main clause is never contained within any other clause
		return -1
	}
	return find_entity_before({ entity_filter: is_opening_any_clause, skip_clauses: true })(index, source_entities)
}

/**
 * Find the head word within the phrase at the given index. There is always exactly one head word.
 */
function get_head_word({ phrase_index, source_entities }: {
	phrase_index: number
	source_entities: EncodingEntity[]
}): EncodingEntity {
	const phrase_type = source_entities[phrase_index].category as string

	const word_type = {
		'Noun Phrase': ['Noun', 'Phrasal'],	// some NPs contain Phrasals that represent Nouns, so we need to consider both
		'Verb Phrase': ['Verb'],
		'Adjective Phrase': ['Adjective'],
		'Adverb Phrase': ['Adverb'],
	}[phrase_type] ?? []

	const head_index = find_entity_after({
		entity_filter: (entity: EncodingEntity) => word_type.includes(entity.category),
		skip_phrases: true,
		skip_clauses: true,
		break_condition: is_closing_phrase,
	})(phrase_index, source_entities)

	if (head_index === -1) {
		encoding_warnings.push(`Invalid semantic encoding - missing head ${word_type} in ${phrase_type}`)

		return { category: word_type[0], category_abbr: '', value: '', feature_codes: '', features: [], concept: null, pairing_concept: null, pairing_type: null, noun_list_index: null }
	}

	return source_entities[head_index]
}

/**
 * Find the only verb within the clause that the index is within.
 */
function find_verb({ index, source_entities }: {
	index: number
	source_entities: EncodingEntity[]
}): number {
	const verb_index = find_entity_before({
		entity_filter: (entity: EncodingEntity) => entity.category === 'Verb',
		skip_clauses: true,
		break_condition: is_opening_any_clause,
	})(index, source_entities)

	if (verb_index !== -1) {
		return verb_index
	}

	return find_entity_after({
		entity_filter: (entity: EncodingEntity) => entity.category === 'Verb',
		skip_clauses: true,
		break_condition: is_closing_any_clause,
	})(index, source_entities)
}

function find_entity_before({ entity_filter, skip_phrases = false, skip_clauses = false, break_condition = () => false }: EntityCrawlerInit & { entity_filter: EntityFilter }): EntityCrawlerNext {
	return (start_index, source_entities) => {
		for (let i = start_index - 1; i >= 0;) {
			const entity = source_entities[i]
			if (entity_filter(entity)) {
				return i
			} else if (skip_phrases && is_closing_phrase(entity)) {
				i = skip_to_phrase_start({ index: i, source_entities })
			} else if (skip_clauses && is_closing_sub_clause(entity)) {
				i = skip_to_clause_start({ index: i, source_entities })
			} else if (break_condition(entity)) {
				break
			} else {
				i--
			}
		}

		return -1
	}
}

function find_entity_after({ entity_filter, skip_phrases = false, skip_clauses = false, break_condition = () => false }: EntityCrawlerInit & { entity_filter: EntityFilter }): EntityCrawlerNext {
	return (start_index, source_entities) => {
		for (let i = start_index + 1; i < source_entities.length;) {
			const entity = source_entities[i]

			if (entity_filter(entity)) {
				return i
			} else if (skip_phrases && is_opening_phrase(entity)) {
				i = skip_to_phrase_end({ index: i, source_entities })
			} else if (skip_clauses && is_opening_sub_clause(entity)) {
				i = skip_to_clause_end({ index: i, source_entities })
			} else if (break_condition(entity)) {
				break
			} else {
				i++
			}
		}

		return -1
	}
}

/**
 * Finds all the arguments that match one of the given filters, and adds it to the context arguments object according to the provided
 * key and value getters. The argument is always at the top level within the phrase or clause located at the provided start_index.
 */
function find_arguments(argument_infos: ArgumentInfo[]): ContextArgumentFinder {
	return ({ entity_index, source_entities }) => {
		const context_arguments: ContextArguments = {}
		for (let i = entity_index + 1; i < source_entities.length;) {
			const entity = source_entities[i]

			const matched_filter = argument_infos.find(({ filter }) => filter(entity))
			const key = matched_filter?.key(i) || ''
			if (matched_filter && !(key in context_arguments)) {
				// do not overwrite if the key already exists
				// eg. there might be coordinate phrases or clauses, but we only take the first one
				context_arguments[key] = matched_filter.value(i)
			}

			if (is_opening_phrase(entity)) {
				i = skip_to_phrase_end({ index: i, source_entities })
			} else if (is_opening_sub_clause(entity)) {
				i = skip_to_clause_end({ index: i, source_entities })
			} else if ([')', ']', '}'].includes(entity.value)) {
				break
			} else {
				i++
			}
		}

		return context_arguments
	}
}

function is_phrase({ entity, label }: {
	entity: EncodingEntity
	label: string
}) {
	return entity.category === label
}

function is_opening_main_clause(entity: EncodingEntity) {
	return entity.value === '{'
}

function is_opening_sub_clause(entity: EncodingEntity) {
	return entity.value === '['
}

function is_opening_phrase(entity: EncodingEntity) {
	return entity.value === '('
}

function is_closing_phrase(entity: EncodingEntity) {
	return entity.value === ')'
}

function is_closing_sub_clause(entity: EncodingEntity) {
	return entity.value === ']'
}

function is_opening_any_clause(entity: EncodingEntity) {
	return ['[', '{'].includes(entity.value)
}

function is_closing_any_clause(entity: EncodingEntity) {
	return [']', '}'].includes(entity.value)
}

function get_feature_value({ entity, feature }: {
	entity: EncodingEntity
	feature: FeatureName
}): string {
	const feature_lower = feature.toLowerCase()
	const value = entity.features.find(({ name }) => name.toLowerCase() === feature_lower)?.value ?? ''
	return SIMPLIFIED_FEATURE_VALUE_MAP[value] ?? value
}

function has_feature({ entity, feature, value }: {
	entity: EncodingEntity
	feature: FeatureName
	value: FeatureValue
}): boolean {
	return get_feature_value({ entity, feature }).toLowerCase() === value.toLowerCase()
}

function has_features({ entity, feature, values }: {
	entity: EncodingEntity
	feature: FeatureName
	values: FeatureValue[]
}): boolean {
	return values.map(v => v.toLowerCase()).includes(get_feature_value({ entity, feature }).toLowerCase())
}

/**
 * @param index the index in source_entities of an opening subordinate clause
 * @return the index after the corresponding closing clause boundary
 */
function skip_to_clause_end({ index, source_entities }: {
	index: number
	source_entities: EncodingEntity[]
}) {
	return find_entity_after({ entity_filter: is_closing_sub_clause, skip_clauses: true })(index, source_entities) + 1
}

/**
 * @param index the index in source_entities of a closing subordinate clause
 * @return the index before the corresponding opening clause boundary
 */
function skip_to_clause_start({ index, source_entities }: {
	index: number
	source_entities: EncodingEntity[]
}) {
	return find_entity_before({ entity_filter: is_opening_sub_clause, skip_clauses: true })(index, source_entities) - 1
}

/**
 * @param index the index in source_entities of an opening phrase boundary
 * @return the index after the corresponding closing phrase boundary
 */
function skip_to_phrase_end({ index, source_entities }: {
	index: number
	source_entities: EncodingEntity[]
}) {
	return find_entity_after({ entity_filter: is_closing_phrase, skip_phrases: true })(index, source_entities) + 1
}

/**
 * @param index the index in source_entities of a closing phrase boundary
 * @return the index before the corresponding opening phrase boundary
 */
function skip_to_phrase_start({ index, source_entities }: {
	index: number
	source_entities: EncodingEntity[]
}) {
	return find_entity_before({ entity_filter: is_opening_phrase, skip_phrases: true })(index, source_entities) - 1
}
