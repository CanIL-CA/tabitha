import { describe, expect, test } from 'vitest'
import type { PageSourceEntity } from '#lib/types.js'
import { check_phrase_structure } from './phrase_structure'
import { open_clause, close_clause, open_phrase, close_phrase, word, structured, concept, noun_phrase } from './test_entities'

describe('check_phrase_structure', () => {
	const issue_reasons = (entities: PageSourceEntity[]) => check_phrase_structure({ source_entities: structured(entities) }).map(({ reason }) => reason)

	test('accepts a phrase with exactly one head word', () => {
		expect(issue_reasons([open_clause(), ...noun_phrase({ stem: 'tree' }), close_clause()])).toEqual([])
	})

	test('flags a phrase with no head word', () => {
		const entities = [open_clause(), open_phrase({ category: 'Noun Phrase' }), close_phrase(), close_clause()]
		expect(check_phrase_structure({ source_entities: structured(entities) })).toEqual([
			{ check: 'phrase_structure', reason: 'phrase_without_head', entity_id: 1, head_category: 'Noun', head_ids: [] },
		])
	})

	test('flags a phrase with more than one head word', () => {
		const entities = [
			open_phrase({ category: 'Noun Phrase' }),
			word({ category: 'Noun', concept: concept({ stem: 'tree' }) }),
			word({ category: 'Noun', concept: concept({ stem: 'rock' }) }),
			close_phrase(),
		]
		expect(check_phrase_structure({ source_entities: structured(entities) })).toMatchObject([
			{ reason: 'phrase_with_multiple_heads', entity_id: 0, head_ids: [1, 2] },
		])
	})

	test('flags a head word that is not directly in its own kind of phrase', () => {
		const entities = [
			open_phrase({ category: 'Verb Phrase' }),
			word({ category: 'Verb', concept: concept({ stem: 'run', part_of_speech: 'Verb' }) }),
			word({ category: 'Noun', concept: concept({ stem: 'tree' }) }),
			close_phrase(),
		]
		expect(check_phrase_structure({ source_entities: structured(entities) })).toEqual([
			{ check: 'phrase_structure', reason: 'orphan_head_word', entity_id: 2, expected_phrase: 'Noun Phrase', parent_category: 'Verb Phrase' },
		])
	})

	test('flags a head word outside any phrase', () => {
		const entities = [open_clause(), word({ category: 'Noun', concept: concept({ stem: 'tree' }) }), close_clause()]
		expect(check_phrase_structure({ source_entities: structured(entities) })).toMatchObject([
			{ reason: 'orphan_head_word', parent_category: 'Clause' },
		])
	})

	describe('adjective phrase usage', () => {
		const adjective_phrase_in = ({ parent, usage }: { parent: 'Noun Phrase' | 'Clause' | 'Adjective Phrase'; usage: string }): PageSourceEntity[] => {
			const open_parent = parent === 'Clause' ? open_clause() : open_phrase({ category: parent })
			const close_parent = parent === 'Clause' ? close_clause() : close_phrase()
			const adjective = word({ category: 'Adjective', concept: concept({ stem: 'big', part_of_speech: 'Adjective' }) })
			return [open_parent, open_phrase({ category: 'Adjective Phrase', features: { Usage: usage } }), adjective, close_phrase(), close_parent]
		}
		const usage_issues = (entities: PageSourceEntity[]) =>
			check_phrase_structure({ source_entities: structured(entities) }).filter(({ reason }) => reason === 'adjective_usage_mismatch')

		test('accepts a usage feature matching the structure', () => {
			expect(usage_issues(adjective_phrase_in({ parent: 'Noun Phrase', usage: 'Attributive' }))).toEqual([])
			expect(usage_issues(adjective_phrase_in({ parent: 'Clause', usage: 'Predicative' }))).toEqual([])
		})

		test('flags an attributive feature on a phrase in a clause', () => {
			expect(usage_issues(adjective_phrase_in({ parent: 'Clause', usage: 'Attributive' }))).toEqual([
				{ check: 'phrase_structure', reason: 'adjective_usage_mismatch', entity_id: 1, usage_feature: 'Attributive', structural_usage: 'Predicative', parent_category: 'Clause' },
			])
		})

		test('flags a predicative feature on a phrase in a noun phrase', () => {
			expect(usage_issues(adjective_phrase_in({ parent: 'Noun Phrase', usage: 'Predicative' }))).toMatchObject([
				{ usage_feature: 'Predicative', structural_usage: 'Attributive' },
			])
		})

		test('leaves an unset feature to the unset feature check, and skips phrases inside adjective phrases', () => {
			expect(usage_issues(adjective_phrase_in({ parent: 'Clause', usage: '' }))).toEqual([])
			expect(usage_issues(adjective_phrase_in({ parent: 'Adjective Phrase', usage: 'Predicative' }))).toEqual([])
		})
	})

	test('does not require adpositions or conjunctions to be inside a phrase', () => {
		const entities = [
			open_clause(),
			word({ category: 'Adposition', concept: concept({ stem: 'because', part_of_speech: 'Adposition' }) }),
			word({ category: 'Conjunction', concept: concept({ stem: 'and', part_of_speech: 'Conjunction' }) }),
			close_clause(),
		]
		expect(issue_reasons(entities)).toEqual([])
	})
})
