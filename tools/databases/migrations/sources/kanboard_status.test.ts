import { describe, expect, it } from 'bun:test'
import { to_verse_statuses } from './kanboard_status'

describe('to_verse_statuses', () => {
	it("gives each passage its column's status, whether the card is a verse range or a whole chapter", () => {
		const { verse_statuses } = to_verse_statuses([
			{ title: 'Romans 1:1-16', column: 'Phase 3 Polishing' },
			{ title: 'Genesis 1', column: 'Complete' },
			{ title: 'Jeremiah 6:1-10', column: 'Stack' },
		])

		expect(verse_statuses).toEqual([
			{ range: { type: 'Bible', id_primary: 'Romans', id_secondary: '1', id_tertiary_start: 1, id_tertiary_end: 16 }, status: 'Final Review in Progress' },
			{ range: { type: 'Bible', id_primary: 'Genesis', id_secondary: '1', id_tertiary_start: null, id_tertiary_end: null }, status: 'Ready to Translate' },
			{ range: { type: 'Bible', id_primary: 'Jeremiah', id_secondary: '6', id_tertiary_start: 1, id_tertiary_end: 10 }, status: 'Not Started' },
		])
	})

	it(`reads "Psalm" as the Psalms book and a one-chapter book's verse range as chapter 1`, () => {
		const { verse_statuses } = to_verse_statuses([
			{ title: 'Psalm 23', column: 'Drafter' },
			{ title: 'Jude 1-8', column: 'Checker' },
		])

		expect(verse_statuses.map(({ range }) => range)).toEqual([
			{ type: 'Bible', id_primary: 'Psalms', id_secondary: '23', id_tertiary_start: null, id_tertiary_end: null },
			{ type: 'Bible', id_primary: 'Jude', id_secondary: '1', id_tertiary_start: 1, id_tertiary_end: 8 },
		])
	})

	it("skips cards whose title isn't a passage of a canonical book", () => {
		const { verse_statuses, skipped } = to_verse_statuses([
			{ title: '** EXAMPLE** Doug 1:1-7', column: 'Uncategorized' },
			{ title: 'Test Card #1  Book of David 12:1-10', column: 'Stack' },
			{ title: 'Luke 22', column: 'Stack' },
		])

		expect(skipped).toEqual(['** EXAMPLE** Doug 1:1-7', 'Test Card #1  Book of David 12:1-10'])
		expect(verse_statuses.map(({ range }) => range.id_primary)).toEqual(['Luke'])
	})

	it('reports titles on more than one card, keeping both so the later card is applied last', () => {
		const { verse_statuses, duplicated } = to_verse_statuses([
			{ title: 'Ezekiel 15:1-8', column: 'Reviewer' },
			{ title: 'Ezekiel 15:1-8', column: 'Stack' },
		])

		expect(duplicated).toEqual(['Ezekiel 15:1-8'])
		expect(verse_statuses.map(({ status }) => status)).toEqual(['Initial Analysis in Progress', 'Not Started'])
	})

	it('stops on a column with no status rather than guessing one', () => {
		expect(() => to_verse_statuses([
			{ title: 'Matthew 5:1-12', column: 'Complete' },
			{ title: 'Matthew 5:13-16', column: 'Final Proofread' },
		])).toThrow('"Final Proofread"')
	})
})
