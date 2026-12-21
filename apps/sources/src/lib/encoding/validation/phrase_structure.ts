import { is_boundary_start } from '#lib/encoding/entity_filters.js'
import type { SourceEntityCategory } from '@tabitha/types'
import type { PageSourceEntity } from '#lib/types.js'
import type { PhraseStructureIssue } from './issues'
import { get_feature_value, find_children } from './shared'
import { find_structural_adjective_phrase_usage } from './case_frames'

// Only these four word categories head a phrase. Adpositions, conjunctions, particles and phrasals are legitimately found directly in clauses and phrases.
const HEAD_CATEGORY_BY_PHRASE: Record<string, SourceEntityCategory> = {
	'Noun Phrase': 'Noun',
	'Verb Phrase': 'Verb',
	'Adjective Phrase': 'Adjective',
	'Adverb Phrase': 'Adverb',
}

const PHRASE_BY_HEAD_CATEGORY: Record<string, SourceEntityCategory> = {
	'Noun': 'Noun Phrase',
	'Verb': 'Verb Phrase',
	'Adjective': 'Adjective Phrase',
	'Adverb': 'Adverb Phrase',
}

function find_phrase_head_issues({ source_entities, phrase }: { source_entities: PageSourceEntity[]; phrase: PageSourceEntity }): PhraseStructureIssue[] {
	const head_category = HEAD_CATEGORY_BY_PHRASE[phrase.category]
	const head_ids = find_children({ source_entities, parent: phrase })
		.filter(({ category }) => category === head_category)
		.map(({ id }) => id)

	const reason = head_ids.length === 0 ? 'phrase_without_head' : 'phrase_with_multiple_heads'
	return head_ids.length === 1 ? [] : [{ check: 'phrase_structure', reason, entity_id: phrase.id, head_category, head_ids }]
}

function find_orphan_head_issues({ source_entities, word }: { source_entities: PageSourceEntity[]; word: PageSourceEntity }): PhraseStructureIssue[] {
	const expected_phrase = PHRASE_BY_HEAD_CATEGORY[word.category]
	if (!expected_phrase) return []

	const parent_category = source_entities[word.parent_id]?.category ?? ''
	return parent_category === expected_phrase
		? []
		: [{ check: 'phrase_structure', reason: 'orphan_head_word', entity_id: word.id, expected_phrase, parent_category }]
}

// An unset Usage is left to check_unset_features.
function find_adjective_usage_issues({ source_entities, phrase }: { source_entities: PageSourceEntity[]; phrase: PageSourceEntity }): PhraseStructureIssue[] {
	const structural_usage = find_structural_adjective_phrase_usage({ source_entities, phrase })
	const usage_feature = get_feature_value({ entity: phrase, feature_name: 'Usage' })
	if (!structural_usage || usage_feature === '' || usage_feature === structural_usage) return []

	const parent_category = source_entities[phrase.parent_id]?.category ?? ''
	return [{ check: 'phrase_structure', reason: 'adjective_usage_mismatch', entity_id: phrase.id, usage_feature, structural_usage, parent_category }]
}

export function check_phrase_structure({ source_entities }: { source_entities: PageSourceEntity[] }): PhraseStructureIssue[] {
	const phrases = source_entities.filter(entity => is_boundary_start(entity) && entity.category in HEAD_CATEGORY_BY_PHRASE)
	const adjective_phrases = phrases.filter(({ category }) => category === 'Adjective Phrase')

	return [
		...phrases.flatMap(phrase => find_phrase_head_issues({ source_entities, phrase })),
		...source_entities.flatMap(word => find_orphan_head_issues({ source_entities, word })),
		...adjective_phrases.flatMap(phrase => find_adjective_usage_issues({ source_entities, phrase })),
	]
}
