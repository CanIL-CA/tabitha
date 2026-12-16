import type { ChangeDiffEncodings } from '#lib/types.js'
import type { Reference } from '@tabitha/types'

export type ChangeDiffResult = { encodings: ChangeDiffEncodings } | { error: string }

type LoadChangeDiffOptions = {
	readonly reference: Reference
	readonly batch_id: number
}

export async function load_change_diff({ reference, batch_id }: LoadChangeDiffOptions): Promise<ChangeDiffResult> {
	const { type, id_primary, id_secondary, id_tertiary } = reference
	const url = `/protected/changes/${encodeURIComponent(type)}/${encodeURIComponent(id_primary)}/${id_secondary}/${id_tertiary}?batch_id=${batch_id}`

	try {
		const response = await fetch(url)
		if (!response.ok) return { error: 'Failed to load this change.' }

		return { encodings: await response.json() as ChangeDiffEncodings }
	} catch (err) {
		return { error: err instanceof Error ? err.message : 'Failed to load this change.' }
	}
}
