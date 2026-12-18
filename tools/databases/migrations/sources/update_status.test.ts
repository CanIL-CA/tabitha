import { describe, expect, it } from 'bun:test'
import type { SourceStatus, VerseStatusRecord } from './kanboard_status'
import { count_status_changes, type CurrentStatuses } from './update_status'

function card({ chapter, verses, status }: {
	chapter: string
	verses: [number, number]
	status: SourceStatus
}): VerseStatusRecord {
	return {
		range: { type: 'Bible', id_primary: 'Romans', id_secondary: chapter, id_tertiary_start: verses[0], id_tertiary_end: verses[1] },
		status,
	}
}

// Romans 1:1-2 has a card in Complete; Romans 2 has none, so it's Not Started.
const MATCHING_D1: CurrentStatuses = {
	verses: [
		{ type: 'Bible', id_primary: 'Romans', id_secondary: 1, id_tertiary: 1, status: 'Ready to Translate' },
		{ type: 'Bible', id_primary: 'Romans', id_secondary: 1, id_tertiary: 2, status: 'Ready to Translate' },
		{ type: 'Bible', id_primary: 'Romans', id_secondary: 2, id_tertiary: 1, status: 'Not Started' },
	],
	chapters: [
		{ type: 'Bible', id_primary: 'Romans', id_secondary: 1, status: 'Ready to Translate' },
		{ type: 'Bible', id_primary: 'Romans', id_secondary: 2, status: 'Not Started' },
	],
}

describe('count_status_changes', () => {
	it('finds nothing to change when D1 already matches Kanboard', async () => {
		const verse_statuses = [card({ chapter: '1', verses: [1, 2], status: 'Ready to Translate' })]

		expect(await count_status_changes({ current: MATCHING_D1, verse_statuses })).toEqual({ changed_verses: 0, changed_chapters: 0 })
	})

	it('counts the verses and chapter of a card that moved to another column', async () => {
		const verse_statuses = [card({ chapter: '1', verses: [1, 2], status: 'Final Review in Progress' })]

		expect(await count_status_changes({ current: MATCHING_D1, verse_statuses })).toEqual({ changed_verses: 2, changed_chapters: 1 })
	})

	it('counts the verses and chapter of a deleted card, which go back to Not Started', async () => {
		expect(await count_status_changes({ current: MATCHING_D1, verse_statuses: [] })).toEqual({ changed_verses: 2, changed_chapters: 1 })
	})

	it('counts a chapter row D1 is missing', async () => {
		const verse_statuses = [card({ chapter: '1', verses: [1, 2], status: 'Ready to Translate' })]
		const current = { ...MATCHING_D1, chapters: MATCHING_D1.chapters.slice(0, 1) }

		expect(await count_status_changes({ current, verse_statuses })).toEqual({ changed_verses: 0, changed_chapters: 1 })
	})
})
