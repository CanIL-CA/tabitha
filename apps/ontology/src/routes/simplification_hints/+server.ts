import { cached_json } from '@tabitha/api-client'
import { get_simplification_hints } from '#lib/server/ontology.js'
import type { RequestHandler } from './$types'
import type { ConceptSearchFilter, SimplificationHint } from '@tabitha/types'

export async function GET({ url: { searchParams }, locals: { db_ontology } }: Parameters<RequestHandler>[0]) {
	const complex_term = searchParams.get('complex_term') ?? ''
	const category = searchParams.get('category') ?? ''

	const concept_filter: ConceptSearchFilter = {
		q: complex_term,
		scope: 'stems',
		category,
	}

	const matches = await get_simplification_hints(db_ontology)(concept_filter)

	// The API's contract is SimplificationHint, without the id the app's own edit links use
	const hints: SimplificationHint[] = matches.map(({ stem, sense, part_of_speech, structure, pairing, explication, ontology_status, level }) => ({
		stem,
		sense,
		part_of_speech,
		structure,
		pairing,
		explication,
		ontology_status,
		level,
	}))

	return cached_json({ data: hints })
}
