import { EMPTY_HOW_TO_FIELDS } from '#lib/how_to/how_to.js'
import type { HowToFields } from '#lib/types.js'
import type { PartOfSpeech } from '@tabitha/types'
import type { PageServerLoad } from './$types'

// Reaching this page only requires PROTECTED_ACCESS (enforced in hooks.server.ts for all /protected routes):
// a user who can't update concepts can still submit an entry, which waits for approval.
// The stem, sense and part_of_speech parameters settle the term, e.g. when adding an entry from a concept card.
export async function load({ url: { searchParams } }: Parameters<PageServerLoad>[0]) {
	const stem = searchParams.get('stem')
	const fields: HowToFields = {
		...EMPTY_HOW_TO_FIELDS,
		stem: stem ?? '',
		sense: searchParams.get('sense') ?? '',
		part_of_speech: (searchParams.get('part_of_speech') ?? EMPTY_HOW_TO_FIELDS.part_of_speech) as PartOfSpeech,
	}
	return { fields, term_locked: !!stem }
}
