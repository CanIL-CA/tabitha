import { describe, expect, test } from 'vitest'
import { check_noun_list } from './noun_list'
import { word, structured, concept } from './test_entities'

describe('check_noun_list', () => {
	test('flags an index assigned more than one concept', () => {
		const entities = structured([
			word({ category: 'Noun', concept: concept({ stem: 'tree' }), noun_list_index: '1' }),
			word({ category: 'Noun', concept: concept({ stem: 'rock' }), noun_list_index: '1' }),
			word({ category: 'Noun', concept: concept({ stem: 'river' }), noun_list_index: '2' }),
		])
		expect(check_noun_list({ source_entities: entities })).toEqual([
			{ check: 'noun_list', reason: 'multiple_concepts', noun_list_index: '1', entity_ids: [0, 1], nouns: ['tree-A', 'rock-A'] },
		])
	})

	test('flags an index with no nouns when a later index is in use', () => {
		const entities = structured([
			word({ category: 'Noun', concept: concept({ stem: 'tree' }), noun_list_index: '1' }),
			word({ category: 'Noun', concept: concept({ stem: 'river' }), noun_list_index: '4' }),
		])
		expect(check_noun_list({ source_entities: entities })).toEqual([
			{ check: 'noun_list', reason: 'unused_index', noun_list_index: '2' },
			{ check: 'noun_list', reason: 'unused_index', noun_list_index: '3' },
		])
	})

	test('does not flag unused indexes after the last one in use', () => {
		const entities = structured([word({ category: 'Noun', concept: concept({ stem: 'tree' }), noun_list_index: '1' })])
		expect(check_noun_list({ source_entities: entities })).toEqual([])
	})

	test('accepts several entities sharing one concept', () => {
		const entities = structured([
			word({ category: 'Noun', concept: concept({ stem: 'tree' }), noun_list_index: '1' }),
			word({ category: 'Noun', concept: concept({ stem: 'tree' }), noun_list_index: '1' }),
		])
		expect(check_noun_list({ source_entities: entities })).toEqual([])
	})
})
