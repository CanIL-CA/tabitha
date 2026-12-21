import { describe, expect, test } from 'vitest'
import { check_unset_features } from './unset_features'
import { open_clause, close_clause, structured } from './test_entities'

describe('check_unset_features', () => {
	test('reports the names of features with an empty value', () => {
		const entities = structured([
			open_clause({ Type: 'Independent', 'Illocutionary Force': '', Location: '' }),
			close_clause(),
		])
		expect(check_unset_features({ source_entities: entities })).toEqual([
			{ check: 'unset_feature', entity_id: 0, feature_names: ['Illocutionary Force', 'Location'] },
		])
	})

	test('ignores spare features and entities with every feature set', () => {
		const entities = structured([open_clause({ Type: 'Independent', 'Spare 1': '' }), close_clause()])
		expect(check_unset_features({ source_entities: entities })).toEqual([])
	})
})
