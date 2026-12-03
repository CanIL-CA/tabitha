import { get_previous_reference } from '#lib/data/navigation.js'
import { get_source_data } from '#lib/data/read.js'
import { generate_verse_text } from '#lib/generation/generator.js'
import { verse_generation } from '#lib/generation/verse_generation.js'
import { error } from '@sveltejs/kit'
import { env } from 'cloudflare:workers'
import { audience_numbers } from '@tabitha/domain'
import { LANGUAGE } from '@tabitha/generator/engine_source'
import type { RequestHandler } from './$types'
import type { Reference } from '@tabitha/types'

const AUDIENCE_NUMBERS = audience_numbers(LANGUAGE)

export async function POST({ locals: { db }, params: { type, id_primary, id_secondary, id_tertiary }, request }: Parameters<RequestHandler>[0]) {
	const { audience = 1 } = await request.json().catch(() => ({})) as { audience?: number }
	if (!AUDIENCE_NUMBERS.includes(audience)) error(400, `audience must be one of ${AUDIENCE_NUMBERS.join(', ')}`)

	const reference: Reference = { type, id_primary, id_secondary, id_tertiary }
	const source = await get_source_data({ db, ...reference })
	if (!source) error(404, 'Unknown source reference.')

	const previous_reference = await get_previous_reference({ db, reference })
	const previous_source = previous_reference && await get_source_data({ db, ...previous_reference })
	const generation = verse_generation({ reference, encoding: source.semantic_encoding, previous_encoding: previous_source?.semantic_encoding })
	if ('error' in generation) return Response.json({ error: generation.error }, { status: 422 })

	const { status, body } = await generate_verse_text({ generator: env.GENERATOR, ...generation.job, audience })
	return Response.json(body, { status })
}
