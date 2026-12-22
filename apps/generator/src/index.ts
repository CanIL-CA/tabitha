import create_engine from '#engine/tbta.js'
import ENGINE_WASM from '#engine/tbta.wasm'
import ONTOLOGY_DB from '#engine/Ontology.sqlite'
import ENGLISH_DB from '#engine/English.sqlite'
import RULES from '#engine/rules.json'
import { generate_verse, load_engine, type EngineModule } from './engine'
import { parse_generate_batch_request, parse_generate_request, type GenerateJob } from './generate_request'
import { SOURCE_TEXTS_BY_NAME } from '@tabitha/domain'

const LANGUAGE = 'English'

// One engine per isolate. Loading it (lexicons, mappings) is the slow part, about 5 s of CPU on
// Cloudflare; each verse afterwards takes well under 100 ms.
let engine_ready: Promise<EngineModule> | undefined
const engine_log: string[] = []

async function start_engine() {
	const engine = await load_engine({
		create_engine,
		wasm_module: ENGINE_WASM,
		databases: {
			'Ontology.sqlite': new Uint8Array(ONTOLOGY_DB),
			[`${LANGUAGE}.sqlite`]: new Uint8Array(ENGLISH_DB),
		},
		log: line => engine_log.push(line),
	})
	// The engine opens its databases and loads the lexicons on the first generation, so run an
	// empty one now: that makes /warm do the slow part ahead of the user's first real request.
	generate_verse({ engine, language: LANGUAGE, source: SOURCE_TEXTS_BY_NAME['Bible'], audience: 1, book: 1, chapter: 1, verse: 1, segment: 'last', encoding: '', previous_encoding: '' })
	return engine
}

function get_engine() {
	engine_ready ??= start_engine()
	return engine_ready
}

type GenerateResult = { text: string } | { error: string, log: string[] }

function generate({ engine, job }: { engine: EngineModule, job: GenerateJob }): GenerateResult {
	engine_log.length = 0
	const text = generate_verse({ engine, language: LANGUAGE, ...job })
	// The engine reports failures on stderr and returns an empty string, so pass its log back.
	if (text === '') return { error: 'The engine produced no text', log: [...engine_log] }
	return { text }
}

async function handle_generate(request: Request) {
	const parsed = parse_generate_request(await request.json().catch(() => null))
	if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 })

	const result = generate({ engine: await get_engine(), job: parsed.job })
	return Response.json(result, { status: 'error' in result ? 422 : 200 })
}

// A verse the engine can't generate is one failed result, not a failed batch. rules_version is the
// complex concept insertion rules version of the Ontology bundled with the engine.
async function handle_generate_batch(request: Request) {
	const parsed = parse_generate_batch_request(await request.json().catch(() => null))
	if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 })

	const engine = await get_engine()
	const results = parsed.jobs.map(job => generate({ engine, job }))
	return Response.json({ rules_version: RULES.rules_version, results })
}

async function handle_warm() {
	await get_engine()
	return Response.json({ ready: true })
}

type Env = {
	ASSETS: { fetch(request: Request): Promise<Response> }
}

// What a browser needs to run the engine itself. The binary files are gzipped (see scripts/fetch_engine.ts).
const BROWSER_FILES = new Set(['tbta.js', 'tbta.wasm.gz', 'Ontology.sqlite.gz', `${LANGUAGE}.sqlite.gz`])
const FILES_PREFIX = '/files/'

function handle_file({ request, env, name }: { request: Request, env: Env, name: string }) {
	if (!BROWSER_FILES.has(name)) return Response.json({ error: 'Not found' }, { status: 404 })
	// Passing the request's headers along lets an If-None-Match revalidation come back as a 304.
	return env.ASSETS.fetch(new Request(new URL(`/${name}`, request.url), { headers: request.headers }))
}

export default {
	async fetch(request: Request, env: Env) {
		const { pathname } = new URL(request.url)
		if (request.method === 'POST' && pathname === '/generate') return handle_generate(request)
		if (request.method === 'POST' && pathname === '/generate/batch') return handle_generate_batch(request)
		if (request.method === 'POST' && pathname === '/warm') return handle_warm()
		if (request.method === 'GET' && pathname.startsWith(FILES_PREFIX)) return handle_file({ request, env, name: pathname.slice(FILES_PREFIX.length) })
		return Response.json({ error: 'Not found' }, { status: 404 })
	},
}
