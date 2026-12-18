import type { Fetcher, ScheduledController } from '@cloudflare/workers-types'

export type SchedulerEnv = {
	readonly ONTOLOGY: Fetcher
	readonly SOURCES: Fetcher
	readonly SCHEDULER_TOKEN: string
}

type Job = (env: SchedulerEnv) => Promise<void>

type CallAppEndpointOptions = {
	readonly app: Fetcher
	readonly url: string
	readonly token: string
}

/**
 * Each cron in wrangler.jsonc's "triggers" runs the job listed here. Jobs only call an app's own
 * endpoint -- the work itself stays in the app (ADR 0018), since SvelteKit's Cloudflare adapter
 * exposes no `scheduled` handler of its own.
 */
export const JOBS_BY_CRON: Record<string, Job> = {
	'0 */12 * * *': env => call_app_endpoint({
		app: env.ONTOLOGY,
		url: 'https://ontology.tabitha.bible/scheduled/sync',
		token: env.SCHEDULER_TOKEN,
	}),
	'*/15 * * * *': () => check_health(),
	// Each run rebuilds a capped number of verses, so a full rebuild after new rules spans many runs.
	'5,20,35,50 * * * *': env => call_app_endpoint({
		app: env.SOURCES,
		url: 'https://sources.tabitha.bible/scheduled/examples',
		token: env.SCHEDULER_TOKEN,
	}),
}

/** Every production app with a custom domain. The probe fetches the public URL, so DNS and routing are covered too. */
export const HEALTH_CHECK_URLS = [
	'https://tabitha.bible',
	'https://editor.tabitha.bible',
	'https://ontology.tabitha.bible',
	'https://sources.tabitha.bible',
	'https://targets.tabitha.bible',
	'https://survey.tabitha.bible',
	'https://copilot.tabitha.bible',
]

const HEALTH_CHECK_TIMEOUT_MS = 10_000

export default {
	// Awaited rather than handed to ctx.waitUntil, so a failed job marks the cron run itself as failed.
	async scheduled(controller: ScheduledController, env: SchedulerEnv): Promise<void> {
		const job = JOBS_BY_CRON[controller.cron]
		if (!job) {
			console.warn(`scheduler: no job for cron "${controller.cron}"`)
			return
		}

		await job(env)
	},
}

/**
 * Fetches every URL before failing, so one down app doesn't hide another. Each failure is logged as its
 * own Error naming the URL, which Workers Issues groups per app; the throw then marks the cron run failed.
 */
async function check_health(): Promise<void> {
	const failures = await Promise.all(HEALTH_CHECK_URLS.map(probe_url))
	const failed_urls = failures.filter(failure => failure !== null)
	for (const failure of failed_urls) console.error(failure)

	if (failed_urls.length > 0) throw new Error(`scheduler: ${failed_urls.length} of ${HEALTH_CHECK_URLS.length} health checks failed`)

	console.info(`scheduler: ${HEALTH_CHECK_URLS.length} health checks passed`)
}

async function probe_url(url: string): Promise<Error | null> {
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS) })
		return response.ok ? null : new Error(`scheduler: health check ${url} returned ${response.status}`)
	} catch (error) {
		return new Error(`scheduler: health check ${url} failed: ${error instanceof Error ? error.message : error}`)
	}
}

async function call_app_endpoint({ app, url, token }: CallAppEndpointOptions): Promise<void> {
	// SvelteKit's CSRF guard refuses a POST with no content-type and no same-site Origin as a cross-site
	// form submission, before the endpoint's own token check ever runs. A bound request also arrives
	// with only the headers set here, and ontology's Better Auth resolves its base URL from Host.
	const headers = { 'authorization': `Bearer ${token}`, 'content-type': 'application/json', 'host': new URL(url).host }
	const response = await app.fetch(url, { method: 'POST', headers })
	const body = await response.text()
	if (!response.ok) throw new Error(`scheduler: ${url} failed with ${response.status}: ${body}`)

	console.info(`scheduler: ${url} -> ${body}`)
}
