export type GenerationResult = { text?: string, error?: string }

export async function generate_on_server({ generate_url, audience }: { generate_url: string, audience: number }): Promise<GenerationResult> {
	try {
		const response = await fetch(generate_url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ audience }),
		})
		const result = await response.json().catch(() => ({})) as { text?: string, error?: string, message?: string }
		if (response.ok && result.text) return { text: result.text }
		return { error: result.error ?? result.message ?? `Generation failed (${response.status}).` }
	}
	catch {
		return { error: 'Generation failed. Check your connection and try again.' }
	}
}
