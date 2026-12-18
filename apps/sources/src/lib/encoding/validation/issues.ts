import type { ConceptKey, SourceEntityCategory } from '@tabitha/types'

export type ValidationSeverity = 'error' | 'warning'

export type EntityRef = { entity_id: number }
type EntityRefs = { entity_ids: number[] }

export type AlternateIssue = EntityRef & {
	check: 'alternate'
	feature_name: string
	value: string
	expected: { direction: 'before' | 'after'; values: string[] }
}

export type MultipleConceptsIssue = EntityRefs & {
	check: 'noun_list'
	reason: 'multiple_concepts'
	noun_list_index: string
	nouns: string[]
}

export type UnusedIndexIssue = {
	check: 'noun_list'
	reason: 'unused_index'
	noun_list_index: string
}

export type NounListIssue = MultipleConceptsIssue | UnusedIndexIssue

export type ConceptLevelReason = 'complex_outside_complex_context' | 'concept_not_simple' | 'pairing_concept_not_complex'

// Reported once for a concept and reason, with every entity that uses it, since the problem is the concept's level rather than any one use.
export type ConceptLevelIssue = EntityRefs & {
	check: 'concept_level'
	concept: ConceptKey
	level: number
	reason: ConceptLevelReason
}

// `concept` is the concept the issue is about, which is the pairing concept when the word has a pairing and that is the one with the problem.
type CaseFrameBase = {
	check: 'case_frame'
	category: SourceEntityCategory
	concept: ConceptKey
}

// For verbs `present` holds theta grid arguments, for other words it holds usages like 'modify_noun_phrase'.
export type CaseFrameMismatchIssue = CaseFrameBase & EntityRef & {
	reason: 'frame_mismatch'
	present: string[]
	current_categories: string[]
	missing_required: string[]
	unexpected: string[]
}

// Reported once for each way a concept is used (its `present` arguments or usages), with every entity that uses it that way, since the categories to add are the same for all of them.
export type NoCategoriesIssue = CaseFrameBase & EntityRefs & {
	reason: 'no_categories'
	present: string[]
}

export type CaseFrameIssue = CaseFrameMismatchIssue | NoCategoriesIssue

export type PhraseHeadIssue = EntityRef & {
	check: 'phrase_structure'
	reason: 'phrase_without_head' | 'phrase_with_multiple_heads'
	head_category: SourceEntityCategory
	head_ids: number[]
}

export type OrphanHeadWordIssue = EntityRef & {
	check: 'phrase_structure'
	reason: 'orphan_head_word'
	expected_phrase: SourceEntityCategory
	parent_category: SourceEntityCategory
}

export type AdjectivePhraseUsageIssue = EntityRef & {
	check: 'phrase_structure'
	reason: 'adjective_usage_mismatch'
	usage_feature: string
	structural_usage: string
	parent_category: SourceEntityCategory
}

export type PhraseStructureIssue = PhraseHeadIssue | OrphanHeadWordIssue | AdjectivePhraseUsageIssue

export type UnsetFeatureIssue = EntityRef & {
	check: 'unset_feature'
	feature_names: string[]
}

export type UnpairedBracketIssue = EntityRef & {
	check: 'bracket'
	reason: 'unclosed' | 'unmatched'
	bracket: string
}

export type MismatchedBracketIssue = EntityRef & {
	check: 'bracket'
	reason: 'mismatched'
	bracket: string
	opened_with: string
}

export type BracketIssue = UnpairedBracketIssue | MismatchedBracketIssue

export type ValidationIssue = BracketIssue | AlternateIssue | NounListIssue | ConceptLevelIssue | CaseFrameIssue | PhraseStructureIssue | UnsetFeatureIssue
