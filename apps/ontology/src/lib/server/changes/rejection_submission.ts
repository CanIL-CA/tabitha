import { is_json_object, type BodyProblem } from '@tabitha/api-client'

export type RejectionSubmission = {
	reason?: string
}

/** The body a Reject button submits, for a concept or a how-to suggestion: an optional reason for the suggester. */
export function parse_rejection_submission(body: unknown): RejectionSubmission | BodyProblem {
	if (!is_json_object(body)) return { problem: 'Send the rejection as a JSON object' }

	const { reason } = body
	if (reason !== undefined && typeof reason !== 'string') return { problem: 'reason must be text' }

	return reason === undefined ? {} : { reason }
}
