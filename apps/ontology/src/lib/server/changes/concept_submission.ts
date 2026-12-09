import { is_json_object, type BodyProblem } from '@tabitha/api-client'
import type { ConceptSubmission } from '#lib/types.js'
import type { PartOfSpeech } from '@tabitha/types'

const KEY_FIELDS = ['stem', 'sense', 'part_of_speech'] as const

// The Concepts columns allow NULL, so a concept loaded for editing can send any of these back as null.
const NULLABLE_TEXT_FIELDS = ['level', 'gloss', 'brief_gloss', 'curated_examples'] as const

/** The body the concept create and update pages submit. Builds a fresh object, so fields the pages don't send never reach a change. */
export function parse_concept_submission(body: unknown): ConceptSubmission | BodyProblem {
	if (!is_json_object(body)) return { problem: 'Send the concept as a JSON object' }

	const missing_key_fields = KEY_FIELDS.filter(field => typeof body[field] !== 'string')
	if (missing_key_fields.length) return { problem: `${missing_key_fields.join(', ')} must be text` }

	const invalid_text_fields = NULLABLE_TEXT_FIELDS.filter(field => body[field] !== null && typeof body[field] !== 'string')
	if (invalid_text_fields.length) return { problem: `${invalid_text_fields.join(', ')} must be text` }

	const { stem, sense, part_of_speech, level, gloss, brief_gloss, curated_examples, categories, change_id, comment } = body
	if (!Array.isArray(categories) || !categories.every(category => typeof category === 'string')) return { problem: 'categories must be a list of text' }
	if (change_id !== undefined && !Number.isInteger(change_id)) return { problem: 'change_id must be a whole number' }
	if (comment !== undefined && typeof comment !== 'string') return { problem: 'comment must be text' }

	return {
		stem: stem as string,
		sense: sense as string,
		part_of_speech: part_of_speech as PartOfSpeech,
		level: level as string,
		gloss: gloss as string,
		brief_gloss: brief_gloss as string,
		curated_examples: curated_examples as string,
		categories,
		...change_id === undefined ? {} : { change_id: change_id as number },
		...comment === undefined ? {} : { comment: comment as string },
	}
}
