import { is_used_in_source } from '#lib/encoding/features.js'
import type { PageSourceEntity } from '#lib/types.js'
import type { UnsetFeatureIssue } from './issues'

export function check_unset_features({ source_entities }: { source_entities: PageSourceEntity[] }): UnsetFeatureIssue[] {
	return source_entities.flatMap(({ id, category, features }) => {
		const feature_names = features
			.filter(feature => feature.value === '' && is_used_in_source(category)(feature))
			.map(({ name }) => name)
		return feature_names.length ? [{ check: 'unset_feature' as const, entity_id: id, feature_names }] : []
	})
}
