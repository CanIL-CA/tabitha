import { lookup_by_source_text } from '#lib/data/by_source_text.js'
import { parse_references } from '#lib/data/parse_references.js'
import { get_verse_encoding_availability } from '#lib/data/encoded.js'
import type { RequestHandler } from './$types'
import { read_json_body } from '@tabitha/api-client'

export async function POST({ locals: { source_db }, request }: Parameters<RequestHandler>[0]) {
	const references = await read_json_body({ request, parse: parse_references })

	const results = await lookup_by_source_text({
		references,
		source_db,
		lookup: get_verse_encoding_availability,
		fallback: reference => ({ reference, has_encoding: false }),
	})

	return Response.json(results)
}
