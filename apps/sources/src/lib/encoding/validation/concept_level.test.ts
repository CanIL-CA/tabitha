import { describe, expect, test } from 'vitest'
import { group_senses_by_concept } from '#lib/data/ontology_senses.js'
import { check_concept_level } from './concept_level'
import { open_clause, close_clause, open_phrase, close_phrase, word, structured, concept, sense } from './test_entities'

describe('check_concept_level', () => {
	const SIMPLE = concept({ stem: 'follower' })
	const COMPLEX = concept({ stem: 'disciple' })
	const senses = group_senses_by_concept([
		sense({ concept: SIMPLE, level: 1 }),
		sense({ concept: COMPLEX, level: 3 }),
	])

	test('accepts a simple concept paired with a complex one', () => {
		const entities = structured([word({ category: 'Noun', concept: SIMPLE, pairing_concept: COMPLEX, pairing_type: 'simple-complex' })])
		expect(check_concept_level({ source_entities: entities, senses })).toEqual([])
	})

	test('flags a pairing whose members have swapped levels', () => {
		const entities = structured([word({ category: 'Noun', concept: COMPLEX, pairing_concept: SIMPLE, pairing_type: 'simple-complex' })])
		expect(check_concept_level({ source_entities: entities, senses }).map(({ reason }) => reason))
			.toEqual(['concept_not_simple', 'pairing_concept_not_complex'])
	})

	test('combines every swapped pairing of the same concepts into one issue per reason', () => {
		const swapped = { category: 'Noun', concept: COMPLEX, pairing_concept: SIMPLE, pairing_type: 'simple-complex' } as const
		const entities = structured([word(swapped), word(swapped)])
		expect(check_concept_level({ source_entities: entities, senses })).toEqual([
			{ check: 'concept_level', entity_ids: [0, 1], concept: COMPLEX, level: 3, reason: 'concept_not_simple' },
			{ check: 'concept_level', entity_ids: [0, 1], concept: SIMPLE, level: 1, reason: 'pairing_concept_not_complex' },
		])
	})

	test('flags a complex concept outside a complex alternate', () => {
		const entities = structured([word({ category: 'Noun', concept: COMPLEX })])
		expect(check_concept_level({ source_entities: entities, senses })).toEqual([
			{ check: 'concept_level', entity_ids: [0], concept: COMPLEX, level: 3, reason: 'complex_outside_complex_context' },
		])
	})

	test('combines every use of a complex concept outside a complex alternate into one issue', () => {
		const entities = structured([
			word({ category: 'Noun', concept: COMPLEX }),
			word({ category: 'Noun', concept: SIMPLE }),
			word({ category: 'Noun', concept: COMPLEX }),
		])
		expect(check_concept_level({ source_entities: entities, senses })).toEqual([
			{ check: 'concept_level', entity_ids: [0, 2], concept: COMPLEX, level: 3, reason: 'complex_outside_complex_context' },
		])
	})

	test('accepts a complex concept nested within a complex alternate', () => {
		const entities = structured([
			open_clause({ 'Vocabulary Alternate': 'Single Sentence - Complex Vocabulary Alternate' }),
			open_phrase({ category: 'Noun Phrase' }),
			word({ category: 'Noun', concept: COMPLEX }),
			close_phrase(),
			close_clause(),
		])
		expect(check_concept_level({ source_entities: entities, senses })).toEqual([])
	})

	test('skips concepts whose level is unknown', () => {
		const entities = structured([word({ category: 'Noun', concept: concept({ stem: 'mystery' }) })])
		expect(check_concept_level({ source_entities: entities, senses })).toEqual([])
	})
})
