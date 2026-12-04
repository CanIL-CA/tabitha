import { load_ontology_senses } from '#lib/data/ontology_senses.js'
import { get_source_data } from '#lib/data/read.js'
import { build_noun_list_rows } from '#lib/data/noun_list.js'
import { structure_semantic_encoding, transform_semantic_encoding } from '#lib/encoding/semantic_encoding.js'
import { warm_generator } from '#lib/generation/generator.js'
import { verse_generation } from '#lib/generation/verse_generation.js'
import * as workers from 'cloudflare:workers'
import type { PageServerLoad } from './$types'
import type { PageData } from '#lib/types.js'

export async function load({ locals: { db, ontology_db }, parent }: Parameters<PageServerLoad>[0]) {
	// workerd provides waitUntil; this app's cloudflare:workers types don't declare it yet.
	const { waitUntil } = workers as { waitUntil?: (promise: Promise<unknown>) => void }
	if (workers.env.GENERATOR) waitUntil?.(warm_generator({ generator: workers.env.GENERATOR }))

	const { nav_data } = await parent()
	const reference = nav_data.current

	// the source is already confirmed to exist by the layout loader
	const source = (await get_source_data({ db, ...reference }))!

	const transformed_semantic_encoding = await transform_semantic_encoding({ ontology_db, semantic_encoding: source.semantic_encoding })
	const parsed_semantic_encoding = structure_semantic_encoding(transformed_semantic_encoding)
	const noun_list = build_noun_list_rows({ source_entities: parsed_semantic_encoding })
	const ontology_senses = await load_ontology_senses(parsed_semantic_encoding)

	const data: PageData = {
		source: {
			...source,
			parsed_semantic_encoding,
			noun_list,
		},
		ontology_senses,
	}
	// Everything the browser needs to generate this verse itself, so it works offline once loaded.
	const previous_source = nav_data.previous && await get_source_data({ db, ...nav_data.previous })
	return { ...data, generation: verse_generation({ reference, encoding: source.semantic_encoding, previous_encoding: previous_source?.semantic_encoding }) }
}
