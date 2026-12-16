import { load_source_feature_map, load_target_feature_map } from '#lib/encoding/features.js'
import { transform_semantic_encoding, transform_target_encoding } from '#lib/encoding/semantic_encoding.js'
import { simplify_encoding } from '#lib/encoding/simplify.js'
import type { RequestHandler } from './$types'
import type { EncodingEntity } from '@tabitha/types'

export async function GET({ locals: { ontology_db }, url: { searchParams } }: Parameters<RequestHandler>[0]) {
	const raw_encoding = searchParams.get('raw_encoding') ?? ''
	const simple = searchParams.get('simple') === 'true'
	const project = searchParams.get('project') ?? ''

	const source_feature_map = await load_source_feature_map(ontology_db)
	const is_target = raw_encoding.includes('~\\z1')
	const parsed_encoding: EncodingEntity[] = is_target
		? await transform_target_encoding({ semantic_encoding: raw_encoding, feature_map: await load_target_feature_map(project) ?? source_feature_map })
		: await transform_semantic_encoding({ semantic_encoding: raw_encoding, feature_map: source_feature_map })

	return simple
		? Response.json({ parsed_encoding: simplify_encoding(parsed_encoding) })
		: Response.json({ parsed_encoding })
}
