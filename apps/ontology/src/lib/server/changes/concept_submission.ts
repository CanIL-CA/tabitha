import { is_json_object, type BodyProblem } from '@tabitha/api-client'
import type { ConceptHowToEntry, ConceptSubmission } from '#lib/types.js'
import type { PartOfSpeech } from '@tabitha/types'

const KEY_FIELDS = ['stem', 'sense', 'part_of_speech'] as const

const HOW_TO_ENTRY_FIELDS = ['structure', 'pairing', 'explication', 'notes'] as const satisfies (keyof ConceptHowToEntry)[]

// The Concepts columns allow NULL, so a concept loaded for editing can send any of these back as null.
const NULLABLE_TEXT_FIELDS = ['gloss', 'brief_gloss', 'curated_examples'] as const

/** The body the concept create and update pages submit. Builds a fresh object, so fields the pages don't send never reach a change. */
export function parse_concept_submission(body: unknown): ConceptSubmission | BodyProblem {
	if (!is_json_object(body)) return { problem: 'Send the concept as a JSON object' }

	const missing_key_fields = KEY_FIELDS.filter(field => typeof body[field] !== 'string')
	if (missing_key_fields.length) return { problem: `${missing_key_fields.join(', ')} must be text` }

	const invalid_text_fields = NULLABLE_TEXT_FIELDS.filter(field => body[field] !== null && typeof body[field] !== 'string')
	if (invalid_text_fields.length) return { problem: `${invalid_text_fields.join(', ')} must be text` }
	if (body.level !== null && !Number.isInteger(body.level)) return { problem: 'level must be a whole number' }

	const { stem, sense, part_of_speech, level, gloss, brief_gloss, curated_examples, categories, change_id, comment, how_to } = body
	if (!Array.isArray(categories) || !categories.every(category => typeof category === 'string')) return { problem: 'categories must be a list of text' }
	if (change_id !== undefined && !Number.isInteger(change_id)) return { problem: 'change_id must be a whole number' }
	if (comment !== undefined && typeof comment !== 'string') return { problem: 'comment must be text' }

	const parsed_how_to = how_to === undefined ? undefined : parse_how_to_entry(how_to)
	if (parsed_how_to && 'problem' in parsed_how_to) return parsed_how_to

	return {
		stem: stem as string,
		sense: sense as string,
		part_of_speech: part_of_speech as PartOfSpeech,
		level: level as number,
		gloss: gloss as string,
		brief_gloss: brief_gloss as string,
		curated_examples: curated_examples as string,
		categories,
		...change_id === undefined ? {} : { change_id: change_id as number },
		...comment === undefined ? {} : { comment: comment as string },
		...parsed_how_to === undefined ? {} : { how_to: parsed_how_to },
	}
}

function parse_how_to_entry(how_to: unknown): ConceptHowToEntry | BodyProblem {
	if (!is_json_object(how_to)) return { problem: 'how_to must be an object' }

	const invalid_fields = HOW_TO_ENTRY_FIELDS.filter(field => typeof how_to[field] !== 'string')
	if (invalid_fields.length) return { problem: `${invalid_fields.map(field => `how_to.${field}`).join(', ')} must be text` }

	const { structure, pairing, explication, notes } = how_to as Record<typeof HOW_TO_ENTRY_FIELDS[number], string>
	return { structure, pairing, explication, notes }
}
