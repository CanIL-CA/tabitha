import { get_parsed_source } from '#lib/data/read.js'
import { error } from '@sveltejs/kit'
import type { RequestHandler } from './$types'
import type { Reference, SourceResult } from '@tabitha/types'

export async function GET({ locals: { db, ontology_db }, params: { type, id_primary, id_secondary, id_tertiary } }: Parameters<RequestHandler>[0]) {
	const reference: Reference = { type, id_primary, id_secondary, id_tertiary }
	const source = await get_parsed_source({ db, ontology_db, reference })

	if (!source) {
		error(404, 'Unknown source reference.')
	}

	const data: SourceResult = source
	return Response.json(data)
}
