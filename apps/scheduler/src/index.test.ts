import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { strip_jsonc_comments } from '@tabitha/domain/patterns'
import scheduler, { HEALTH_CHECK_URLS, JOBS_BY_CRON, type SchedulerEnv } from './index'
import type { Fetcher, ScheduledController } from '@cloudflare/workers-types'

function create_env(response: Response): SchedulerEnv & { ONTOLOGY: { fetch: ReturnType<typeof vi.fn> } } {
	return {
		ONTOLOGY: { fetch: vi.fn(async () => response) } as unknown as Fetcher & { fetch: ReturnType<typeof vi.fn> },
		SOURCES: NO_APP,
		SCHEDULER_TOKEN: 's3cret',
	}
}

// For a binding the cron under test shouldn't call
const NO_APP = { fetch: async () => new Response('Not found', { status: 404 }) } as unknown as Fetcher

/**
 * Stands in for a deployed SvelteKit app (ontology, sources). It copies SvelteKit 3's CSRF guard
 * (`is_csrf_forbidden`, not exported by the package): a POST with no content-type, or a form one, from
 * another origin is refused before the route runs. It also copies Better Auth's dynamic base URL, which
 * every request passes through: a bound request arrives with only the headers its caller set, and
 * without an allowed Host the session lookup throws.
 */
function create_app({ self_origin, endpoint }: { self_origin: string, endpoint: string }): { app: Fetcher, synced_runs: string[] } {
	const synced_runs: string[] = []
	const form_content_types = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']

	const fetch = async (...fetch_args: ConstructorParameters<typeof Request>) => {
		const request = new Request(...fetch_args)
		const content_type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
		const looks_like_form = !content_type || form_content_types.includes(content_type)
		if (looks_like_form && request.headers.get('origin') !== self_origin) {
			return new Response(`Cross-site ${request.method} form submissions are forbidden`, { status: 403 })
		}

		if (request.headers.get('host') !== new URL(self_origin).host) {
			return new Response('Dynamic baseURL could not be resolved for this direct auth.api call', { status: 500 })
		}

		if (new URL(request.url).pathname !== endpoint) return new Response('Not found', { status: 404 })
		if (request.headers.get('authorization') !== 'Bearer s3cret') return new Response('Unauthorized', { status: 401 })

		synced_runs.push(request.method)
		return Response.json({ complex_terms: 42 })
	}

	return { app: { fetch } as unknown as Fetcher, synced_runs }
}

function run_cron({ cron, env }: { cron: string, env: SchedulerEnv }): Promise<void> {
	return scheduler.scheduled({ cron } as ScheduledController, env)
}

describe('scheduler', () => {
	beforeEach(() => {
		vi.spyOn(console, 'info').mockImplementation(() => {})
		vi.spyOn(console, 'warn').mockImplementation(() => {})
	})

	it("runs ontology's scheduled sync every 12 hours, past SvelteKit's CSRF guard and Better Auth's host check", async () => {
		const { app, synced_runs } = create_app({ self_origin: 'https://ontology.tabitha.bible', endpoint: '/scheduled/sync' })

		await run_cron({ cron: '0 */12 * * *', env: { ONTOLOGY: app, SOURCES: NO_APP, SCHEDULER_TOKEN: 's3cret' } })

		expect(synced_runs).toEqual(['POST'])
	})

	it("runs sources' exhaustive examples update every 15 minutes, between health checks", async () => {
		const { app, synced_runs } = create_app({ self_origin: 'https://sources.tabitha.bible', endpoint: '/scheduled/examples' })

		await run_cron({ cron: '5,20,35,50 * * * *', env: { ONTOLOGY: NO_APP, SOURCES: app, SCHEDULER_TOKEN: 's3cret' } })

		expect(synced_runs).toEqual(['POST'])
	})

	it('has a job for every cron wrangler.jsonc schedules', () => {
		const config = JSON.parse(strip_jsonc_comments(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))) as { triggers: { crons: string[] } }

		expect(config.triggers.crons.toSorted()).toEqual(Object.keys(JOBS_BY_CRON).toSorted())
	})

	it('fails the cron run when the app answers with an error', async () => {
		const env = create_env(new Response('Unauthorized', { status: 401 }))

		await expect(run_cron({ cron: '0 */12 * * *', env })).rejects.toThrow('401')
	})

	it('calls nothing for a cron with no job', async () => {
		const env = create_env(new Response('ok'))

		await run_cron({ cron: '*/5 * * * *', env })

		expect(env.ONTOLOGY.fetch).not.toHaveBeenCalled()
	})
})

const HEALTH_CRON = '*/15 * * * *'

/** Stands in for the network: each app answers with its configured response, or fails to connect when given an Error. */
function stub_apps({ down }: { down?: Record<string, Response | Error> }) {
	const requested_origins: string[] = []
	vi.stubGlobal('fetch', vi.fn(async (url: string) => {
		const origin = new URL(url).origin
		requested_origins.push(origin)
		const answer = down?.[origin] ?? new Response('ok')
		if (answer instanceof Error) throw answer
		return answer
	}))
	return { requested_origins }
}

describe('health check cron', () => {
	const env = create_env(new Response('ok'))

	beforeEach(() => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
	})

	it('passes when every app answers', async () => {
		const { requested_origins } = stub_apps({})

		await run_cron({ cron: HEALTH_CRON, env })

		expect(requested_origins.sort()).toEqual(HEALTH_CHECK_URLS.map(url => new URL(url).origin).sort())
	})

	it('fails the cron run when an app answers with an error status, naming the app', async () => {
		stub_apps({ down: { 'https://editor.tabitha.bible': new Response('Bad Gateway', { status: 502 }) } })

		await expect(run_cron({ cron: HEALTH_CRON, env })).rejects.toThrow('1 of 7 health checks failed')

		expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('https://editor.tabitha.bible returned 502') }))
	})

	it('fails the cron run when an app cannot be reached', async () => {
		stub_apps({ down: { 'https://ontology.tabitha.bible': new TypeError('Network connection lost') } })

		await expect(run_cron({ cron: HEALTH_CRON, env })).rejects.toThrow('1 of 7 health checks failed')

		expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('https://ontology.tabitha.bible failed: Network connection lost') }))
	})

	it('still checks every app and reports each failure when several are down', async () => {
		const { requested_origins } = stub_apps({
			down: {
				'https://tabitha.bible': new Response('', { status: 522 }),
				'https://targets.tabitha.bible': new Error('timed out'),
			},
		})

		await expect(run_cron({ cron: HEALTH_CRON, env })).rejects.toThrow('2 of 7 health checks failed')

		expect(requested_origins).toHaveLength(HEALTH_CHECK_URLS.length)
		expect(console.error).toHaveBeenCalledTimes(2)
	})
})

type WranglerRoute ={ pattern: string, custom_domain?: boolean, enabled?: boolean }

/** Every app's live production custom domain, read from its `wrangler.jsonc`. Skips routes marked `enabled: false` (www's preview-only domain). */
function production_urls_from_wrangler_configs(): string[] {
	const apps_dir = fileURLToPath(new URL('../../', import.meta.url))
	return readdirSync(apps_dir, { withFileTypes: true })
		.filter(entry => entry.isDirectory())
		.flatMap(entry => {
			const config_text = readFileSync(`${apps_dir}${entry.name}/wrangler.jsonc`, 'utf8')
			const config = JSON.parse(strip_jsonc_comments(config_text)) as { routes?: WranglerRoute[] }
			return config.routes ?? []
		})
		.filter(route => route.custom_domain && route.enabled !== false)
		.map(route => `https://${route.pattern}`)
}

describe('health check URLs', () => {
	it("match every app's production custom domain, so a new app or domain can't go unchecked", () => {
		expect([...HEALTH_CHECK_URLS].sort()).toEqual(production_urls_from_wrangler_configs().sort())
	})
})
