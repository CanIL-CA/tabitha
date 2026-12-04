import { env } from 'cloudflare:workers'
import { is_json_object, read_json_body, type BodyProblem } from '@tabitha/api-client'
import { record_usage_event } from '@tabitha/usage'
import { create_editor_ai_client } from '#lib/server/ai_assist/client.js'
import { generate_phase_1 } from '#lib/server/ai_assist/index.js'

import type { RequestEvent } from './$types'

export async function POST({ request }: RequestEvent) {
	const text = await read_json_body({ request, parse: parse_text })

	const result = await generate_phase_1({ text, ai: create_editor_ai_client() })

	record_usage_event({
		dataset: env.USAGE,
		app: 'editor',
		event: { kind: 'ai_assist', status: result.status, check_status: result.check.status, note_count: result.notes.length, message: result.message },
	})

	return Response.json(result)
}

function parse_text(body: unknown): string | BodyProblem {
	if (!is_json_object(body)) return { problem: 'Send a JSON object with the text to generate from' }
	if (body.text === undefined) return ''
	if (typeof body.text !== 'string') return { problem: '"text" must be a string' }

	return body.text
}
