import { get_source_features } from '#lib/encoding/features.js'
import { DEFAULT_SOURCE_TEXT } from '@tabitha/domain'
import type { RequestHandler } from './$types'
import type { SourceFeature } from '@tabitha/types'
import type { DbFeature } from '#lib/types.js'

export async function GET({ locals: { source_db }, url: { searchParams } }: Parameters<RequestHandler>[0]) {
	const category = searchParams.get('category')?.toLowerCase() ?? ''

	const features = await get_source_features(source_db(DEFAULT_SOURCE_TEXT))
	const filtered_features = category.length ? features.filter(f => f.category.toLowerCase() === category) : features

	return Response.json({
		source: transform(filtered_features),
	})
}

function transform(features: DbFeature[]): SourceFeature[] {
	return features.map(({ category, feature, position, code, value, example }) => ({
		category,
		feature,
		position,
		code,
		value,
		example,
	}))
}
