import { find_sense, type SensesByConcept } from '#lib/data/ontology_senses.js'
import { is_complex_level } from '@tabitha/domain/ontology'
import type { ConceptKey } from '@tabitha/types'
import type { PageSourceEntity } from '#lib/types.js'
import type { EntityRef, ConceptLevelReason, ConceptLevelIssue } from './issues'
import { get_feature_value, type ValidateEncodingOptions } from './shared'

const is_not_complex_level = (level: number): boolean => !is_complex_level(level)

type LevelExpectation = {
	concept: ConceptKey
	is_allowed: (level: number) => boolean
	reason: ConceptLevelReason
}

function get_concept_level({ senses, concept }: { senses: SensesByConcept; concept: ConceptKey }): number | undefined {
	const { level } = find_sense({ senses, concept })
	return level < 0 ? undefined : level
}

function is_in_complex_alternate({ source_entities, entity }: { source_entities: PageSourceEntity[]; entity: PageSourceEntity }): boolean {
	const ancestor = source_entities[entity.parent_id]
	if (!ancestor) return false

	const is_complex = get_feature_value({ entity: ancestor, feature_name: 'Vocabulary Alternate' }).includes('Complex')
	return is_complex || is_in_complex_alternate({ source_entities, entity: ancestor })
}

function find_level_expectations({ source_entities, entity }: { source_entities: PageSourceEntity[]; entity: PageSourceEntity }): LevelExpectation[] {
	const { concept, pairing_concept, pairing_type } = entity
	if (!concept) return []

	if (pairing_type === 'simple-complex' && pairing_concept) {
		return [
			{ concept, is_allowed: is_not_complex_level, reason: 'concept_not_simple' },
			{ concept: pairing_concept, is_allowed: is_complex_level, reason: 'pairing_concept_not_complex' },
		]
	}
	if (pairing_type) return []
	if (is_in_complex_alternate({ source_entities, entity })) return []

	return [{ concept, is_allowed: is_not_complex_level, reason: 'complex_outside_complex_context' }]
}

type EntityLevelIssue = Omit<ConceptLevelIssue, 'entity_ids'> & EntityRef

function find_entity_level_issues({ source_entities, senses }: ValidateEncodingOptions): EntityLevelIssue[] {
	return source_entities.flatMap(entity =>
		find_level_expectations({ source_entities, entity }).flatMap(({ concept, is_allowed, reason }) => {
			const level = get_concept_level({ senses, concept })
			if (level === undefined || is_allowed(level)) return []

			return [{ check: 'concept_level' as const, entity_id: entity.id, concept, level, reason }]
		}),
	)
}

export function check_concept_level({ source_entities, senses }: ValidateEncodingOptions): ConceptLevelIssue[] {
	const issues = find_entity_level_issues({ source_entities, senses })
	const issues_by_concept_and_reason = Map.groupBy(issues, ({ concept, reason }) => `${reason}|${concept.stem}|${concept.sense}|${concept.part_of_speech}`)

	return [...issues_by_concept_and_reason.values()].map(group => ({
		check: 'concept_level',
		concept: group[0].concept,
		level: group[0].level,
		reason: group[0].reason,
		entity_ids: group.map(({ entity_id }) => entity_id),
	}))
}
