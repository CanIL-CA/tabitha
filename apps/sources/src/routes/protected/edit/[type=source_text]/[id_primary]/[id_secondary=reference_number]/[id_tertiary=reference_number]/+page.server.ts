import { load_ontology_senses } from '#lib/data/ontology_senses.js'
import { compact_noun_list_indexes } from '#lib/data/noun_list.js'
import { get_source_data } from '#lib/data/read.js'
import { load_source_feature_map } from '#lib/encoding/features.js'
import { structure_semantic_encoding, transform_semantic_encoding } from '#lib/encoding/semantic_encoding.js'
import type { PageServerLoad } from './$types'

export async function load({ locals: { db, ontology_db }, parent }: Parameters<PageServerLoad>[0]) {
	const { nav_data } = await parent()

	// the source is already confirmed to exist by the layout loader
	const source = (await get_source_data({ db, ...nav_data.current }))!

	const transformed_semantic_encoding = await transform_semantic_encoding({ ontology_db, semantic_encoding: source.semantic_encoding })
	const parsed_semantic_encoding = compact_noun_list_indexes({
		source_entities: structure_semantic_encoding(transformed_semantic_encoding),
	})

	const features = await load_source_feature_map(ontology_db)
	const ontology_senses = await load_ontology_senses(parsed_semantic_encoding)

	// analyzing the phase1 text is not allowed for verses far along in the workflow process
	const allow_analyze = !['Ready to Translate', 'Final Review in Progress'].includes(source.status)

	return {
		source: {
			...source,
			parsed_semantic_encoding,
		},
		features,
		ontology_senses,
		allow_analyze,
	}
}
