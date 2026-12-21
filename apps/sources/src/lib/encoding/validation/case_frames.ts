import { is_boundary_start } from '#lib/encoding/entity_filters.js'
import { find_sense, type SensesByConcept } from '#lib/data/ontology_senses.js'
import { format_concept_sense } from '@tabitha/domain/ontology'
import type { ConceptKey } from '@tabitha/types'
import type { PageSourceEntity } from '#lib/types.js'
import type { CaseFrameMismatchIssue, NoCategoriesIssue, CaseFrameIssue } from './issues'
import { get_feature_value, find_children, type ValidateEncodingOptions, type ClauseOptions } from './shared'

type ArgumentRoleLookup = {
	feature_name: string
	roles: Record<string, string>
}

// Maps the feature value of an argument to the theta grid role names the ontology uses for a verb's categories.
const ARGUMENT_ROLE_LOOKUP_BY_CATEGORY: Record<string, ArgumentRoleLookup> = {
	'Noun Phrase': {
		feature_name: 'Semantic Role',
		roles: {
			'Most Agent-like': 'Agent-like',
			'Most Patient-like': 'Patient-like',
			'State': 'State',
			'Source': 'Source',
			'Destination': 'Destination',
			'Instrument': 'Instrument',
			'Beneficiary': 'Beneficiary',
		},
	},
	'Clause': {
		feature_name: 'Type',
		roles: {
			'Agent (Subject Complement)': 'Agent proposition',
			'Patient (Object Complement)': 'Patient proposition',
		},
	},
}

const OPTIONAL_CATEGORY = /^\((.*)\)$/

function get_argument_role(entity: PageSourceEntity): string | undefined {
	const lookup = ARGUMENT_ROLE_LOOKUP_BY_CATEGORY[entity.category]
	if (!lookup) return undefined

	return lookup.roles[get_feature_value({ entity, feature_name: lookup.feature_name })]
}

function find_enclosing_clause({ source_entities, entity }: { source_entities: PageSourceEntity[]; entity: PageSourceEntity }): PageSourceEntity | undefined {
	const parent = source_entities[entity.parent_id]
	if (!parent) return undefined

	return parent.category === 'Clause' ? parent : find_enclosing_clause({ source_entities, entity: parent })
}


function find_present_arguments({ source_entities, clause }: ClauseOptions): string[] {
	const roles = find_children({ source_entities, parent: clause })
		.filter(is_boundary_start)
		.map(get_argument_role)
		.filter(role => role !== undefined)
	return [...new Set(roles)]
}

// What a word is compared against: the usages or arguments actually present, those the ontology requires, and those it allows.
type CaseFrameProfile = {
	present: string[]
	required: string[]
	allowed: Set<string>
}

type ProfileOptions = {
	source_entities: PageSourceEntity[]
	word: PageSourceEntity
	categories: string[]
}

function build_verb_profile({ source_entities, word, categories }: ProfileOptions): CaseFrameProfile | undefined {
	const clause = find_enclosing_clause({ source_entities, entity: word })
	if (!clause) return undefined

	const current_categories = categories.filter(category => category !== '')
	return {
		present: find_present_arguments({ source_entities, clause }),
		required: current_categories.filter(category => !OPTIONAL_CATEGORY.test(category)),
		allowed: new Set(current_categories.map(category => category.replace(OPTIONAL_CATEGORY, '$1'))),
	}
}

// The ontology encodes a usage as 'always used ...', 'sometimes used ...' or 'never used ...', in a fixed position for each usage.
type UsageProfile = {
	category_offset: number
	usages: string[]
	detect_usages: (options: Omit<ProfileOptions, 'categories'>) => string[] | undefined
}

function get_ancestor_categories({ source_entities, word }: { source_entities: PageSourceEntity[]; word: PageSourceEntity }): [string, string] {
	const parent = source_entities[word.parent_id]
	const grandparent = parent ? source_entities[parent.parent_id] : undefined
	return [parent?.category ?? '', grandparent?.category ?? '']
}

type UsageByContext = Record<string, string>

// A context is the word's parent category, optionally followed by its grandparent's: 'Noun Phrase > Clause'.
function detect_usage_by_context({ source_entities, word, usage_by_context }: { source_entities: PageSourceEntity[]; word: PageSourceEntity; usage_by_context: UsageByContext }): string[] | undefined {
	const [parent, grandparent] = get_ancestor_categories({ source_entities, word })
	const usage = usage_by_context[parent] ?? usage_by_context[`${parent} > ${grandparent}`]
	return usage ? [usage] : undefined
}

const CONJUNCTION_USAGE_BY_CONTEXT: UsageByContext = {
	'Clause': 'conjoin_clauses',
	'Noun Phrase': 'conjoin_noun_phrases',
	'Adjective Phrase': 'conjoin_adjective_phrases',
	'Adverb Phrase': 'conjoin_adverb_phrases',
}

const ADVERB_USAGE_BY_CONTEXT: UsageByContext = {
	'Adverb Phrase > Clause': 'modify_verb_in_clause',
	'Adverb Phrase > Noun Phrase': 'modify_noun_phrase',
	'Adverb Phrase > Adjective Phrase': 'modify_adjective_phrase',
}

const ADPOSITION_USAGE_BY_CONTEXT: UsageByContext = {
	'Noun Phrase > Clause': 'adjunct_phrase',
	'Noun Phrase > Noun Phrase': 'noun_noun_phrase',
	'Clause': 'adverbial_clause',
}

const COMPARATIVE_DEGREES = new Set(['Comparative', 'Intensified Comparative'])
const MOST_AGENT_LIKE = 'Most Agent-like'

// Participants are identified by noun list index, since the index is what links mentions of the same participant. A noun without one falls back to its concept.
function find_agent_identities({ source_entities, clause }: ClauseOptions): Set<string> {
	const agent_identities = find_children({ source_entities, parent: clause })
		.filter(entity => entity.category === 'Noun Phrase' && get_feature_value({ entity, feature_name: 'Semantic Role' }) === MOST_AGENT_LIKE)
		.flatMap(phrase => find_children({ source_entities, parent: phrase }).filter(({ category }) => category === 'Noun'))
		.map(({ noun_list_index, concept }) => noun_list_index ?? (concept ? format_concept_sense(concept) : ''))
		.filter(identity => identity !== '')
	return new Set(agent_identities)
}

function is_same_participant({ source_entities, outer_clause, inner_clause }: { source_entities: PageSourceEntity[]; outer_clause: PageSourceEntity; inner_clause: PageSourceEntity }): boolean {
	const outer_agents = find_agent_identities({ source_entities, clause: outer_clause })
	const inner_agents = find_agent_identities({ source_entities, clause: inner_clause })

	return outer_agents.size > 0
		&& outer_agents.size === inner_agents.size
		&& [...outer_agents].every(agent => inner_agents.has(agent))
}

function detect_predicative_usages({ source_entities, phrase }: { source_entities: PageSourceEntity[]; phrase: PageSourceEntity }): string[] {
	const outer_clause = find_enclosing_clause({ source_entities, entity: phrase })
	const argument_usages = find_children({ source_entities, parent: phrase })
		.filter(is_boundary_start)
		.flatMap(argument => {
			if (argument.category === 'Noun Phrase') return ['predicative_with_nominal_argument']
			if (argument.category !== 'Clause') return []
			if (!outer_clause) return []

			const is_same = is_same_participant({ source_entities, outer_clause, inner_clause: argument })
			return [is_same ? 'predicative_with_same_participant_clause' : 'predicative_with_different_participant_clause']
		})

	return argument_usages.length ? [...new Set(argument_usages)] : ['predicative_without_argument']
}

const ADJECTIVE_PHRASE_USAGE_DETECTORS: Record<string, (options: { source_entities: PageSourceEntity[]; phrase: PageSourceEntity }) => string[]> = {
	Attributive: () => ['attributive'],
	Predicative: detect_predicative_usages,
}

// The usage is read from the structure, not the Usage feature. An adjective phrase within another adjective phrase is ambiguous, so it has no structural usage.
const ADJECTIVE_PHRASE_USAGE_BY_PARENT: Record<string, string> = {
	'Noun Phrase': 'Attributive',
	'Clause': 'Predicative',
}

export function find_structural_adjective_phrase_usage({ source_entities, phrase }: { source_entities: PageSourceEntity[]; phrase: PageSourceEntity }): string | undefined {
	return ADJECTIVE_PHRASE_USAGE_BY_PARENT[source_entities[phrase.parent_id]?.category ?? '']
}

function detect_adjective_usages({ source_entities, word }: Omit<ProfileOptions, 'categories'>): string[] | undefined {
	const phrase = source_entities[word.parent_id]
	if (phrase?.category !== 'Adjective Phrase') return undefined

	const phrase_usage = find_structural_adjective_phrase_usage({ source_entities, phrase })
	if (!phrase_usage) return undefined

	const detect_phrase_usages = ADJECTIVE_PHRASE_USAGE_DETECTORS[phrase_usage]

	const is_comparative = COMPARATIVE_DEGREES.has(get_feature_value({ entity: word, feature_name: 'Degree' }))
	return [...detect_phrase_usages({ source_entities, phrase }), ...is_comparative ? ['comparative'] : []]
}

// The ontology's Adjective categories start with the semantic category, so the usages begin at position 1.
const USAGE_PROFILE_BY_CATEGORY: Record<string, UsageProfile> = {
	Adjective: {
		category_offset: 1,
		usages: ['attributive', 'predicative_without_argument', 'predicative_with_nominal_argument', 'predicative_with_same_participant_clause', 'predicative_with_different_participant_clause', 'comparative'],
		detect_usages: detect_adjective_usages,
	},
	Adposition: {
		category_offset: 0,
		usages: ['adjunct_phrase', 'noun_noun_phrase', 'adverbial_clause'],
		detect_usages: options => detect_usage_by_context({ ...options, usage_by_context: ADPOSITION_USAGE_BY_CONTEXT }),
	},
	Adverb: {
		category_offset: 0,
		usages: ['modify_verb_in_clause', 'modify_noun_phrase', 'modify_adjective_phrase'],
		detect_usages: options => detect_usage_by_context({ ...options, usage_by_context: ADVERB_USAGE_BY_CONTEXT }),
	},
	Conjunction: {
		category_offset: 0,
		usages: ['conjoin_clauses', 'conjoin_noun_phrases', 'conjoin_adjective_phrases', 'conjoin_adverb_phrases'],
		detect_usages: options => detect_usage_by_context({ ...options, usage_by_context: CONJUNCTION_USAGE_BY_CONTEXT }),
	},
}

function get_usage_frequency(category: string | undefined): string {
	return category?.split(' ')[0] ?? ''
}

function build_usage_profile({ source_entities, word, categories }: ProfileOptions): CaseFrameProfile | undefined {
	const { category_offset, usages, detect_usages } = USAGE_PROFILE_BY_CATEGORY[word.category]
	const present = detect_usages({ source_entities, word })
	if (!present) return undefined

	const frequencies = usages.map((usage, i) => ({ usage, frequency: get_usage_frequency(categories[category_offset + i]) }))
	return {
		present,
		required: frequencies.filter(({ frequency }) => frequency === 'always').map(({ usage }) => usage),
		allowed: new Set(frequencies.filter(({ frequency }) => frequency !== 'never').map(({ usage }) => usage)),
	}
}

const CASE_FRAME_PROFILE_BUILDERS: Record<string, (options: ProfileOptions) => CaseFrameProfile | undefined> = {
	Verb: build_verb_profile,
	Adjective: build_usage_profile,
	Adposition: build_usage_profile,
	Adverb: build_usage_profile,
	Conjunction: build_usage_profile,
}

type WordConcept = {
	word: PageSourceEntity
	concept: ConceptKey
	categories: string[]
	build_profile: (options: ProfileOptions) => CaseFrameProfile | undefined
}

// A word with a pairing has two concepts, each with its own categories, but both sit in the same place in the structure.
function find_word_concepts({ senses, word }: { senses: SensesByConcept; word: PageSourceEntity }): WordConcept[] {
	const build_profile = CASE_FRAME_PROFILE_BUILDERS[word.category]
	if (!build_profile) return []

	return [word.concept, word.pairing_concept]
		.filter(concept => concept !== null)
		// Subgroup has a unique usage that there is no current category for, so it is intentionally blank. Because of its ubiquity, let's skip it for now.
		.filter(({ stem }) => stem !== '-Subgroup')
		.map(concept => ({ word, concept, categories: find_sense({ senses, concept }).categories, build_profile }))
}

function has_categories({ categories }: WordConcept): boolean {
	return categories.some(category => category !== '')
}

function find_frame_mismatch({ source_entities, word_concept }: { source_entities: PageSourceEntity[]; word_concept: WordConcept }): CaseFrameMismatchIssue[] {
	const { word, concept, categories, build_profile } = word_concept
	const profile = build_profile({ source_entities, word, categories })
	if (!profile) return []

	const { present, required, allowed } = profile
	const missing_required = required.filter(name => !present.includes(name))
	const unexpected = present.filter(name => !allowed.has(name))
	if (!missing_required.length && !unexpected.length) return []

	const current_categories = categories.filter(category => category !== '')
	return [{ check: 'case_frame', reason: 'frame_mismatch', entity_id: word.id, category: word.category, concept, present, current_categories, missing_required, unexpected }]
}

// The arguments or usages a word shows in the structure, which don't depend on what the ontology says about the word.
function find_present_case_frame({ source_entities, word }: { source_entities: PageSourceEntity[]; word: PageSourceEntity }): string[] {
	const build_profile = CASE_FRAME_PROFILE_BUILDERS[word.category]
	return build_profile?.({ source_entities, word, categories: [] })?.present ?? []
}

type UsedWordConcept = WordConcept & { present: string[] }

function find_missing_categories_issues({ source_entities, word_concepts }: { source_entities: PageSourceEntity[]; word_concepts: WordConcept[] }): NoCategoriesIssue[] {
	const used_word_concepts: UsedWordConcept[] = word_concepts.map(word_concept => ({ ...word_concept, present: find_present_case_frame({ source_entities, word: word_concept.word }) }))
	const groups = Map.groupBy(used_word_concepts, ({ concept, present }) => `${concept.stem}|${concept.sense}|${concept.part_of_speech}|${[...present].sort().join(',')}`)

	return [...groups.values()].map(group => ({
		check: 'case_frame',
		reason: 'no_categories',
		category: group[0].word.category,
		concept: group[0].concept,
		present: group[0].present,
		entity_ids: [...new Set(group.map(({ word }) => word.id))],
	}))
}

export function check_case_frames({ source_entities, senses }: ValidateEncodingOptions): CaseFrameIssue[] {
	const word_concepts = source_entities.flatMap(word => find_word_concepts({ senses, word }))

	return [
		...word_concepts.filter(has_categories).flatMap(word_concept => find_frame_mismatch({ source_entities, word_concept })),
		...find_missing_categories_issues({ source_entities, word_concepts: word_concepts.filter(word_concept => !has_categories(word_concept)) }),
	]
}
