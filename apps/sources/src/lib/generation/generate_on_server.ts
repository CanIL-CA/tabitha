export type GenerationResult = { text?: string, error?: string, unreachable?: boolean }

// Statuses meaning the generator itself couldn't answer. Other failures (a bad request, an engine
// error) would fail the same way in the browser engine.
const UNREACHABLE_STATUSES = new Set([502, 503, 504])

export function is_unreachable_status({ status }: { status: number }) {
	return UNREACHABLE_STATUSES.has(status)
}

export async function generate_on_server({ generate_url, audience }: { generate_url: string, audience: number }): Promise<GenerationResult> {
	try {
		const response = await fetch(generate_url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ audience }),
		})
		const result = await response.json().catch(() => ({})) as { text?: string, error?: string, message?: string }
		if (response.ok && result.text) return { text: result.text }
		const error = result.error ?? result.message ?? `Generation failed (${response.status}).`
		return is_unreachable_status(response) ? { error, unreachable: true } : { error }
	}
	catch {
		return { error: 'The server could not be reached.', unreachable: true }
	}
}
