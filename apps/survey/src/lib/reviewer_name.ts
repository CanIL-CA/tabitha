export type SaveNameResult = { name: string } | { problem: string }

export async function save_reviewer_name({ survey_id, name }: { survey_id: string, name: string }): Promise<SaveNameResult> {
	const result = await fetch(`/r/${survey_id}/name`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ name }),
	})
	if (!result.ok) {
		const message = ((await result.json().catch(() => null)) as { message?: string } | null)?.message
		return { problem: message ?? "That didn't save. Try again." }
	}
	return { name: ((await result.json()) as { name: string }).name }
}
