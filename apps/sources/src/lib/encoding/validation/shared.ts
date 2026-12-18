import { is_boundary_end } from '#lib/encoding/entity_filters.js'
import type { SensesByConcept } from '#lib/data/ontology_senses.js'
import type { PageSourceEntity } from '#lib/types.js'

export type ValidateEncodingOptions = {
	source_entities: PageSourceEntity[]
	senses: SensesByConcept
}

export type ClauseOptions = {
	source_entities: PageSourceEntity[]
	clause: PageSourceEntity
}

export function get_feature_value({ entity, feature_name }: { entity: PageSourceEntity; feature_name: string }): string {
	return entity.features.find(({ name }) => name === feature_name)?.value ?? ''
}

export function find_children({ source_entities, parent }: { source_entities: PageSourceEntity[]; parent: PageSourceEntity }): PageSourceEntity[] {
	return source_entities.filter(entity => entity.parent_id === parent.id && !is_boundary_end(entity))
}
