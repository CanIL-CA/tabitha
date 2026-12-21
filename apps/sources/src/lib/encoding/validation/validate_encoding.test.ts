import { describe, expect, test } from 'vitest'
import { validate_encoding } from './validate_encoding'
import { structured, clause_with, noun_phrase } from './test_entities'

describe('validate_encoding alternates', () => {
	const result_for = ({ feature, values }: { feature: string; values: string[] }) => {
		const entities = structured(values.flatMap(value => clause_with({ [feature]: value })))
		return validate_encoding({ source_entities: entities, senses: {} })
	}
	const analysis = (values: string[]) => result_for({ feature: 'Alternative Analysis', values })

	test.each([
		['has no neighboring clause', ['Literal Alternate']],
		['has a neighbor with no value for the feature', ['Literal Alternate', 'Not Applicable']],
		['has a neighbor that is a different kind of alternate sharing the feature', ['Literal Alternate', 'Biblical Units', 'Contemporary Units']],
		['has a neighbor that is another value of the same kind', ['Literal Alternate', 'Literal Alternate']],
	])('is only a warning when an alternate %s', (_description, values) => {
		const { errors, warnings } = analysis(values)
		expect(errors).toEqual([])
		expect(warnings.length).toBeGreaterThan(0)
		expect(warnings.every(({ check }) => check === 'alternate')).toBe(true)
	})

	test('is only a warning for the vocabulary and rhetorical alternates too', () => {
		const vocabulary = result_for({ feature: 'Vocabulary Alternate', values: ['Single Sentence - Complex Vocabulary Alternate'] })
		expect(vocabulary.errors).toEqual([])
		expect(vocabulary.warnings).toHaveLength(1)

		const rhetorical = result_for({ feature: 'Rhetorical Question', values: ['Content Rhetorical Question', 'Not Applicable'] })
		expect(rhetorical.errors).toEqual([])
		expect(rhetorical.warnings).toHaveLength(1)
	})
})

describe('validate_encoding', () => {
	test('separates errors from warnings', () => {
		const entities = structured([
			...clause_with({ 'Alternative Analysis': 'Literal Alternate', Type: '' }),
			...noun_phrase({ stem: 'tree', noun_list_index: '1' }),
			...noun_phrase({ stem: 'rock', noun_list_index: '1' }),
		])
		const { errors, warnings } = validate_encoding({ source_entities: entities, senses: {} })
		expect(errors.map(({ check }) => check)).toEqual(['unset_feature'])
		expect(warnings.map(({ check }) => check)).toEqual(['alternate', 'noun_list'])
	})
})
