import { describe, expect, it } from 'vitest'
import { audience_numbers, is_audience_number } from './target'

describe('audience_numbers', () => {
	it("numbers a project's audiences from 1", () => {
		expect(audience_numbers('English')).toEqual([1, 2, 3, 4, 5])
		expect(audience_numbers('Swahili')).toEqual([1, 2, 3])
		expect(audience_numbers('Indonesian')).toEqual([1])
	})
})

describe('is_audience_number', () => {
	it.each([1, 5])('accepts English audience %s', audience => {
		expect(is_audience_number({ project: 'English', audience })).toBe(true)
	})

	it.each([
		['zero', 0],
		['past the last audience', 6],
		['a fraction', 1.5],
		['a numeric string', '1'],
		['nothing', undefined],
	])('rejects %s', (_label, audience) => {
		expect(is_audience_number({ project: 'English', audience })).toBe(false)
	})

	it('depends on the project', () => {
		expect(is_audience_number({ project: 'English', audience: 4 })).toBe(true)
		expect(is_audience_number({ project: 'Swahili', audience: 4 })).toBe(false)
	})
})
