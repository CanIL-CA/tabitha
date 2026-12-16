import type { D1DatabaseSession } from '@cloudflare/workers-types'
import { PUBLIC_TARGETS_API_HOST } from '$app/env/public'
import { create_targets_client } from '@tabitha/api-client'
import { GRAMMAR_ONLY_FEATURES, WORD_ENTITY_CATEGORIES } from './lookups'
import type { DbFeature, FeatureInfo, FeatureMap } from '#lib/types.js'
import type {
	SourceEntityCategory,
	EncodingEntityCategory,
	EntityFeature,
	FeatureName,
	SourceEntity,
	SourceFeaturesData,
} from '@tabitha/types'

const targets_client = create_targets_client({ base_url: PUBLIC_TARGETS_API_HOST, cache: true })

// The Ontology owns Features (docs/decisions/0029-feature-definitions-in-the-ontology.md). Its migration
// inserts each feature's values in TBTA's order, which is the order they're listed and defaulted in.
export async function get_source_features(ontology_db: D1DatabaseSession): Promise<DbFeature[]> {
	const sql = 'SELECT category, feature, position, code, value, example FROM Features ORDER BY rowid'
	const { results } = await ontology_db.prepare(sql).all<DbFeature>()
	return results
}

// Features change only when the Ontology migrates, so a Worker can reuse the map between requests for a while.
const SOURCE_FEATURE_MAP_TTL_MS = 10 * 60 * 1000
let cached_source_feature_map: { map: Promise<FeatureMap>, loaded_at: number } | undefined

export function clear_source_feature_map_cache() {
	cached_source_feature_map = undefined
}

export function load_source_feature_map(ontology_db: D1DatabaseSession): Promise<FeatureMap> {
	if (cached_source_feature_map && Date.now() - cached_source_feature_map.loaded_at < SOURCE_FEATURE_MAP_TTL_MS) return cached_source_feature_map.map

	const map = query_source_feature_map(ontology_db)
	const entry = { map, loaded_at: Date.now() }
	cached_source_feature_map = entry
	// don't keep a failed load around
	map.catch(() => {
		if (cached_source_feature_map === entry) cached_source_feature_map = undefined
	})
	return map
}

async function query_source_feature_map(ontology_db: D1DatabaseSession): Promise<FeatureMap> {
	const results = await get_source_features(ontology_db)

	const grouped_by_category = Map.groupBy(results, ({ category }) => category)
	const feature_map_entries = [...grouped_by_category.entries().map(by_feature_name)]
	return new Map(feature_map_entries)
}

export async function load_target_feature_map(project: string): Promise<FeatureMap|undefined> {
	if (!project.length) {
		return undefined
	}
	const results = await targets_client.lookup_features({ project })
	if (!results) {
		console.error(`Failed to load target features for project ${project}`)
		return undefined
	}

	const combined_results = [
		...results.source,
		// Lexical features have their own position indexing, and we want to make sure they are appended to the source ones.
		// We sort by position rather than using the exact value, so we just need to offset the lexical positions
		...results.lexical.map(f => ({ ...f, position: f.position + 100 })),
	]

	const grouped_by_category = Map.groupBy(combined_results, ({ category }) => category)
	const feature_map_entries = [...grouped_by_category.entries().map(by_feature_name)]
	return new Map(feature_map_entries)
}

function by_feature_name(category_entry: [EncodingEntityCategory, DbFeature[]]): [EncodingEntityCategory, FeatureInfo[]] {
	const [category, features] = category_entry
	const infos = [...Map.groupBy(features, ({ feature }) => feature).entries()]
		.toSorted(([, a_features], [, b_features]) => a_features[0].position - b_features[0].position)
		.map(([name, db_features]) => ({ name, values: db_features }))
	return [category, infos]
}

type DecodeFeaturesOptions = {
	raw_feature_codes: string
	category: EncodingEntityCategory
	feature_map: FeatureMap
}

export function decode_features({ raw_feature_codes, category, feature_map }: DecodeFeaturesOptions): SourceFeaturesData {
	if (!raw_feature_codes.length) {
		return { feature_codes: '', features: [], noun_list_index: null }
	}

	const is_noun = category === 'Noun'

	// The first feature is the semantic complexity level, which is set during generation.
	// It is therefore meaningless at this stage and can be dropped.
	// The second feature is the lexical sense, which is treated specially elsewhere.
	// So it too can be dropped from the features.
	const feature_codes = WORD_ENTITY_CATEGORIES.has(category)
		? raw_feature_codes.slice(is_noun ? 3 : 2)
		: raw_feature_codes

	// The third feature on a Noun is the Noun List Index, and its value is just the character itself.
	// This feature is not included in the 'Features' database, and so needs to be handled separately.
	const noun_list_index = is_noun ? raw_feature_codes[2] : null

	const features = feature_codes_to_structure({ category, feature_codes, feature_map })

	return {
		feature_codes,
		features,
		noun_list_index,
	}
}

export function encode_features(entity: SourceEntity): string {
	// Encode the entity's features into the TBTA-compatible format
	if (entity.concept) {
		// The '1' is supposed to represent the complexity level, but is set at generation time. So it is always 1 in the encoding.
		return `1${entity.concept.sense}${entity.noun_list_index || ''}${entity.feature_codes}`
	}
	return entity.feature_codes
}

export function feature_codes_to_structure({ category, feature_codes, feature_map }: { category: EncodingEntityCategory, feature_codes: string, feature_map: FeatureMap }): EntityFeature[] {
	const category_features = feature_map.get(category) || []
	const feature_code_array = [...feature_codes]

	return category_features.map((feature_info, index) => {
		const code = feature_code_array[index]
		const value_info = feature_info.values.find(v => v.code === code)
		if (!value_info) {
			console.warn(`Unknown '${category}' feature code '${code}' of '${feature_info.name}'`)
		}
		const value = value_info?.value || ''
		return { name: feature_info.name, value }
	})
}

export function feature_structure_to_codes({ category, features, feature_map }: { category: EncodingEntityCategory, features: EntityFeature[], feature_map: FeatureMap }): string {
	const category_features = feature_map.get(category) || []
	
	const codes = category_features.map(feature_info => {
		const value = features.find(f => f.name.toLowerCase() === feature_info.name.toLowerCase())?.value.toLowerCase()
		const value_info = feature_info.values.find(v => v.value.toLowerCase() === value)
		if (value && !value_info) {
			console.warn(`Unknown '${category}' feature value '${value}' of '${feature_info.name}'`)
		}
		
		// As a default, first try '.' if it exists as a code, otherwise use the first value
		return value_info?.code || feature_info.values.find(f => f.code === '.')?.code || feature_info.values[0].code
	})
	return codes.join('')
}

export function fill_in_features({ source_entity, feature_map }: { source_entity: SourceEntity, feature_map: FeatureMap }): Omit<SourceFeaturesData, 'noun_list_index'> {
	const { category, features } = source_entity
	const feature_codes = feature_structure_to_codes({ category, features, feature_map })
	// fill in any missing features in the structure
	const new_features = feature_codes_to_structure({ category, feature_codes, feature_map })
	return { feature_codes, features: new_features }
}

export async function transform_features_to_codes({ ontology_db, source_entities }: { ontology_db: D1DatabaseSession, source_entities: SourceEntity[] }): Promise<SourceEntity[]> {
	const feature_map = await load_source_feature_map(ontology_db)

	return source_entities.map(entity => {
		const { feature_codes, features } =	fill_in_features({ source_entity: entity, feature_map })
		return { ...entity, feature_codes, features }
	})
}

export function is_used_in_source(category: SourceEntityCategory): (feature: { name: FeatureName }) => boolean {
	return feature => !feature.name.startsWith('Spare') && !GRAMMAR_ONLY_FEATURES.includes(`${category}-${feature.name}`)
}

export function trim_feature_codes(codes: string) {
	const end_index = [...codes].findLastIndex(c => !['.', 'N'].includes(c))
	return end_index >= 0 ? codes.slice(0, end_index + 1) : ''
}