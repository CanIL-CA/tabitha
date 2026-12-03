import { transform_semantic_encoding, transform_target_encoding } from '#lib/encoding/semantic_encoding.js'
import { simplify_encoding } from '#lib/encoding/simplify.js'
import { DEFAULT_SOURCE_TEXT } from '@tabitha/domain'
import type { RequestHandler } from './$types'
import type { EncodingEntity } from '@tabitha/types'

export async function GET({ locals: { source_db }, url: { searchParams } }: Parameters<RequestHandler>[0]) {
	const raw_encoding = searchParams.get('raw_encoding') ?? ''
	const simple = searchParams.get('simple') === 'true'
	const project = searchParams.get('project') ?? ''
	const db = source_db(DEFAULT_SOURCE_TEXT)
	
	const is_target = raw_encoding.includes('~\\z1')
	const parsed_encoding: EncodingEntity[] = is_target
		? await transform_target_encoding({ db, semantic_encoding: raw_encoding, project })
		: await transform_semantic_encoding({ db, semantic_encoding: raw_encoding })

	return simple
		? Response.json({ parsed_encoding: simplify_encoding(parsed_encoding) })
		: Response.json({ parsed_encoding })
}
