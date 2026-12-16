import { SOURCE_TEXTS } from '@tabitha/domain'
import { get_version } from '#lib/server/changes.js'
import type { PageServerLoad } from './$types'

export async function load({ locals }: Parameters<PageServerLoad>[0]) {
	const source_texts = await Promise.all(SOURCE_TEXTS.map(async type => ({
		type,
		version: await get_version(locals.source_db(type)),
	})))

	return { source_texts }
}
