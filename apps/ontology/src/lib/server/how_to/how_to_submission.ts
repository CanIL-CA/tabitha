import { is_json_object, type BodyProblem } from '@tabitha/api-client'
import type { HowToSubmission } from '#lib/types.js'
import type { PartOfSpeech } from '@tabitha/types'

const TEXT_FIELDS = ['stem', 'sense', 'part_of_speech', 'structure', 'pairing', 'explication', 'notes'] as const

/** The body the how-to create and update pages submit. Builds a fresh object, so fields the pages don't send never reach a change. */
export function parse_how_to_submission(body: unknown): HowToSubmission | BodyProblem {
	if (!is_json_object(body)) return { problem: 'Send the how-to entry as a JSON object' }

	const invalid_text_fields = TEXT_FIELDS.filter(field => typeof body[field] !== 'string')
	if (invalid_text_fields.length) return { problem: `${invalid_text_fields.join(', ')} must be text` }

	const { stem, sense, part_of_speech, structure, pairing, explication, notes, id } = body as Record<string, unknown> & Record<typeof TEXT_FIELDS[number], string>
	if (!stem.trim()) return { problem: 'stem must not be empty' }
	if (!/^[A-Z]?$/.test(sense)) return { problem: 'sense must be a single capital letter, or empty' }
	if (!part_of_speech.trim()) return { problem: 'part_of_speech must not be empty' }
	if (!sense && pairing.trim()) return { problem: 'An unused term (one with no sense) has no suggested pairings' }
	if (id !== undefined && !Number.isInteger(id)) return { problem: 'id must be a whole number' }

	return {
		stem: stem.trim(),
		sense,
		part_of_speech: part_of_speech as PartOfSpeech,
		structure,
		pairing,
		explication,
		notes,
		...id === undefined ? {} : { id: id as number },
	}
}

/** The body the delete button submits: the id of the entry to delete. */
export function parse_how_to_id(body: unknown): { id: number } | BodyProblem {
	if (!is_json_object(body) || !Number.isInteger(body.id)) return { problem: "Send the how-to entry's id as a whole number" }
	return { id: body.id as number }
}
