import { build_noun_list_rows } from '#lib/data/noun_list.js'
import type { PageSourceEntity } from '#lib/types.js'
import type { NounListIssue } from './issues'

export function check_noun_list({ source_entities }: { source_entities: PageSourceEntity[] }): NounListIssue[] {
	return build_noun_list_rows({ source_entities }).flatMap(({ index, noun, entity_ids }): NounListIssue[] => {
		if (!entity_ids.length) return [{ check: 'noun_list', reason: 'unused_index', noun_list_index: index }]

		const nouns = noun.split(', ')
		return nouns.length > 1 ? [{ check: 'noun_list', reason: 'multiple_concepts', noun_list_index: index, entity_ids, nouns }] : []
	})
}
