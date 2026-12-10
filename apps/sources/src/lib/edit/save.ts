import type { SourceChangeSubmission } from '#lib/types.ts'
import type { Reference } from '@tabitha/types'

export type SaveResult = { applied: true } | { applied: false, error: string }

/** Analyzes the current text. Returns `undefined` if the request failed, with the reason in `api_error`. */
export async function save_source({ reference, submission }: { reference: Reference, submission: SourceChangeSubmission }): Promise<SaveResult> {
	const { type, id_primary, id_secondary, id_tertiary } = reference

	try {
		const response = await fetch(
			`/protected/edit/${encodeURIComponent(type)}/${encodeURIComponent(id_primary)}/${id_secondary}/${id_tertiary}/submit`,
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(submission),
			})

		if (!response.ok) {
			const body = await response.json().catch(() => ({}))
			const error = body.message || 'Failed to sync this change.'
			return { applied: false, error }
		}

		const result = (await response.json()) as { applied: boolean }

		if (result.applied) {
			return { applied: true }
		} else {
			return { applied: false, error: 'Unknown error occurred' }
		}
	} catch (err) {
		const error = err instanceof Error ? err.message : 'Failed to analyze text'
		return { applied: false, error }
	}
}
