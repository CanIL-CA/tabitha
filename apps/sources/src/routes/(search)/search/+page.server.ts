import { error, redirect } from '@sveltejs/kit'
import { env } from 'cloudflare:workers'
import { record_usage_event, type SearchEvent } from '@tabitha/usage'
import { search_phase_1 } from '#lib/data/phase_1_search.js'
import { is_reference_query, parse_reference } from '@tabitha/domain/reference'
import type { PageServerLoad } from './$types'
import { source_url } from '@tabitha/domain/urls'

export async function load({ locals: { source_db }, url: { searchParams } }: Parameters<PageServerLoad>[0]) {
	const q = searchParams.get('q')?.trim() ?? ''

	const record_search = (outcome: Pick<SearchEvent, 'scope' | 'result_count' | 'note'>) => {
		if (!q) return
		record_usage_event({ dataset: env.USAGE, app: 'sources', event: { kind: 'search', filter: '', q, ...outcome } })
	}

	if (is_reference_query(q)) {
		const parsed_ref = parse_reference(q)
		if (!parsed_ref) {
			record_search({ scope: 'reference', result_count: 0, note: 'invalid_reference' })
			error(400, 'Invalid reference format. Must be in the format "(book) (chapter):(verse)", "(book) (chapter)", or "(book)"')
		}

		record_search({ scope: 'reference', result_count: null })
		redirect(303, source_url({ base_url: '', reference: parsed_ref }))
	}

	const results = await search_phase_1({ db: source_db('Bible'), q })
	record_search({ scope: 'text', result_count: results.total_count })

	return {
		title: `${q} - Phase 1 search`,
		q,
		results,
	}
}
