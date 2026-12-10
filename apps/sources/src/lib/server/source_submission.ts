import type { SourceChangeSubmission } from '#lib/types.ts'
import { is_json_object, type BodyProblem } from '@tabitha/api-client'

// Some columns do not allow NULL
const TEXT_FIELDS = ['phase_1_encoding', 'semantic_encoding', 'batch_name'] as const

// The Concepts columns allow NULL, so a concept loaded for editing can send any of these back as null.
const NULLABLE_TEXT_FIELDS = ['notes', 'batch_comment'] as const

/** The body the concept create and update pages submit. Builds a fresh object, so fields the pages don't send never reach a change. */
export function parse_new_source_submission(body: unknown): SourceChangeSubmission | BodyProblem {
	if (!is_json_object(body)) return { problem: 'Send the concept as a JSON object' }

	const invalid_text_fields = TEXT_FIELDS.filter(field => body[field] === null || typeof body[field] !== 'string')
	if (invalid_text_fields.length) return { problem: `${invalid_text_fields.join(', ')} must be present and text` }

	const invalid_nullable = NULLABLE_TEXT_FIELDS.filter(field => body[field] !== null && typeof body[field] !== 'string')
	if (invalid_nullable.length) return { problem: `${invalid_nullable.join(', ')} must be text` }

	const { phase_1_encoding, semantic_encoding, notes, batch_name, batch_comment } = body

	// TODO somehow validate the encoding?

	return {
		phase_1_encoding: phase_1_encoding as string,
		semantic_encoding: semantic_encoding as string,
		notes: notes as string,
		batch_name: batch_name as string,
		batch_comment: batch_comment as string,
	}
}
