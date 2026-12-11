import type { EncodingEntity, EntityFeature, SourceSimpleJsonEntity } from '@tabitha/types'
import { format_concept_sense } from '@tabitha/domain/ontology'

export function simplify_encoding(entities: EncodingEntity[]): SourceSimpleJsonEntity[] {
	const cleaned = clean_encoding(entities)
	const structured = structure_encoding(cleaned)
	return structured
}

function clean_encoding(entities: EncodingEntity[]): SourceSimpleJsonEntity[] {
	const end_categories_map: Record<string, string> = {
		')': 'Phrase End',
		']': 'Clause End',
		'}': 'Clause Sentence End',
	}
	return entities.map(entity => {
		const entries: [string, unknown][] = []
		entries.push(['category', end_categories_map[entity.value] ?? entity.category])
		if (entity.concept) {
			entries.push(['concept', format_concept_sense(entity.concept)])
		}
		if (entity.pairing_concept) {
			entries.push(['pairing_concept', format_concept_sense(entity.pairing_concept)])
		}
		if (entity.target) {
			entries.push(['target', entity.target])
		}
		const simple_features = simplify_features({ features: entity.features, category: entity.category })
		if (entity.noun_list_index) {
			simple_features['Noun List Index'] = entity.noun_list_index
		}
		if (Object.keys(simple_features).length) {
			entries.push(['features', simple_features])
		}
		return Object.fromEntries(entries) as SourceSimpleJsonEntity
	})
}

type RemovableFeature = [string|null, string|null, string|null]
function simplify_features({ features, category }: { features: EntityFeature[], category: string }): Record<string, string> {
	const values_to_remove: RemovableFeature[] = [
		[null, null, ''],
		[null, null, '.'],
		[null, null, 'Not Applicable'],
		[null, null, 'Unspecified'],
		[null, 'Sequence', null],
		[null, 'Implicit', 'No'],
		['Adjective', 'Degree', 'No Degree'],
		['Adverb', 'Degree', 'No Degree'],
		['Verb', 'Adjective Degree', 'No Degree'],
		['Noun', 'Surface Realization', 'Noun'],
		['Noun', 'Polarity', 'Affirmative'],
		['Verb', 'Polarity', 'Affirmative'],
		['Verb', 'Aspect', 'Unmarked'],
		['Verb', 'Mood', 'Indicative'],
		['Clause', 'Topic NP', 'Most Agent-like'],
		['Clause', 'Illocutionary Force', 'Declarative'],
		['Clause', 'Discourse Genre', 'Climactic Narrative Story'],
		['Clause', 'Salience Band', 'Primary Storyline'],
		['Noun Phrase', 'Relativized', 'No'],
	].filter(([cat]) => cat === null || cat === category) as RemovableFeature[]

	const feature_entries = features.map(({ name, value }) => [name, value])
		.filter(([name]) => name.length)
		.filter(([name, value]) => 
			!values_to_remove.some(([, rm_name, rm_value]) => (rm_name === null || rm_name === name) && (rm_value === null || rm_value === value)))
	return Object.fromEntries(feature_entries)
}

function structure_encoding(encoding: SourceSimpleJsonEntity[]): SourceSimpleJsonEntity[] {
	const structured: SourceSimpleJsonEntity[] = []
	const parent_stack: SourceSimpleJsonEntity[] = []

	const end_categories = ['Phrase End', 'Clause End', 'Clause Sentence End']
	const start_categories = ['Clause', 'Noun Phrase', 'Verb Phrase', 'Adjective Phrase', 'Adverb Phrase']
	for (const entity of encoding) {
		if (end_categories.includes(entity.category)) {
			const parent = parent_stack.pop()
			// a close with nothing open (stray bracket in the source data) has no entity to emit
			if (parent && !parent_stack.length) {
				structured.push(parent)
			}
		} else if (entity.category === 'period') {
			// don't bother including the periods
		} else if (parent_stack.length) {
			parent_stack.at(-1)!.children?.push(entity)
		}

		if (start_categories.includes(entity.category)) {
			entity.children = []
			parent_stack.push(entity)
		}
	}
	return structured
}