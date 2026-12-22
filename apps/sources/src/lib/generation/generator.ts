// Proof of concept: verse text generation through apps/generator (TBTA's engine as WebAssembly).

// A service binding ignores the host, but fetch() needs an absolute URL.
const GENERATOR_URL = 'https://generator.internal'

// Workers' Fetcher and the DOM's fetch disagree on Request/Response types though they're the same
// objects at runtime, so accept plain objects (as @tabitha/api-client's ServiceBinding does).
export type GeneratorBinding = {
	fetch(input: string, init?: object): Promise<object>
}

export async function generate_verse_text({ generator, source, book, chapter, verse, encoding, previous_encoding, audience, segment }: {
	generator: GeneratorBinding
	source: number
	book: number
	chapter: number
	verse: number
	encoding: string
	previous_encoding: string
	audience: number
	segment?: 'complex_concept_insertion' | 'last'
}) {
	const response = await generator.fetch(`${GENERATOR_URL}/generate`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ source, book, chapter, verse, encoding, previous_encoding, audience, segment }),
	}) as Response
	if (generator_not_running(response)) return { status: 503, body: { error: GENERATOR_NOT_RUNNING } }
	return { status: response.status, body: await response.json() as { text?: string, error?: string } }
}

export type BatchJob = {
	source: number
	book: number
	chapter: number
	verse: number
	encoding: string
	previous_encoding: string
	audience: number
	segment: 'complex_concept_insertion' | 'last'
}

export type BatchResult = { text: string } | { error: string }

/**
 * Generates many verses in one call. A request can reach only 32 Workers through service bindings, so a
 * caller that needs many verses can't make one call each. Throws when the batch as a whole fails; a verse
 * the engine can't generate is one `{ error }` result.
 * @returns the complex concept insertion rules version of the generator's bundled Ontology, and one result per job
 */
export async function generate_verse_texts({ generator, jobs }: { generator: GeneratorBinding, jobs: BatchJob[] }): Promise<{ rules_version: number, results: BatchResult[] }> {
	const response = await generator.fetch(`${GENERATOR_URL}/generate/batch`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ jobs }),
	}) as Response
	if (generator_not_running(response)) throw new Error(GENERATOR_NOT_RUNNING)
	if (!response.ok) throw new Error(`The generator refused a batch of ${jobs.length} verses (${response.status}): ${await response.text()}`)

	const body = await response.json() as { rules_version: number, results: BatchResult[] }
	if (body.results.length !== jobs.length) throw new Error(`The generator answered ${body.results.length} results for ${jobs.length} verses`)
	return body
}

export const GENERATOR_NOT_RUNNING = "The generator isn't running. From the repo root, start it with `bun run dev:generator`, or start everything with `bun run dev`."

// In local dev the binding reaches the generator through wrangler's dev registry. When it isn't
// running, the binding itself answers with a plain-text 503 ('Worker "generator" not found');
// the generator answers its own errors in JSON.
export function generator_not_running(response: Response) {
	return response.status === 503 && !response.headers.get('content-type')?.startsWith('application/json')
}

// The engine's files, for browsers that run it themselves (see engine_worker.ts).
export async function fetch_engine_file({ generator, name, if_none_match }: { generator: GeneratorBinding, name: string, if_none_match: string | null }) {
	const headers: Record<string, string> = if_none_match ? { 'if-none-match': if_none_match } : {}
	return await generator.fetch(`${GENERATOR_URL}/files/${encodeURIComponent(name)}`, { headers }) as Response
}

// The engine's first generation in a fresh Worker takes seconds; warming it when a verse page
// opens usually hides that wait.
export async function warm_generator({ generator }: { generator: GeneratorBinding }) {
	await generator.fetch(`${GENERATOR_URL}/warm`, { method: 'POST' }).catch(() => undefined)
}
