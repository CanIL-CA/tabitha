import { describe, expect, it } from 'bun:test'
import { choose_run } from './run'

describe('choose_run', () => {
	it("uses the plain date for a day's first run", () => {
		expect(choose_run({ date: '2026-12-04', unfinished: [], taken: [] })).toEqual({ run: '2026-12-04', resuming: false })
	})

	it('numbers a run on a date that already has one', () => {
		expect(choose_run({ date: '2026-12-04', unfinished: [], taken: ['2026-12-04', '2026-12-04-2'] })).toEqual({ run: '2026-12-04-3', resuming: false })
	})

	it('resumes an unfinished run rather than starting another', () => {
		expect(choose_run({ date: '2026-12-04', unfinished: ['2026-12-04-2'], taken: ['2026-12-04', '2026-12-04-2'] })).toEqual({ run: '2026-12-04-2', resuming: true })
	})
})
