import { describe, expect, it } from 'vitest'
import { audience_name, audience_number, audience_numbers, AUDIENCES_BY_PROJECT, PREFERRED_AUDIENCE, TARGET_PROJECTS } from './target'

describe('PREFERRED_AUDIENCE', () => {
	it.each(TARGET_PROJECTS)("is one of %s's audiences", project => {
		expect(AUDIENCES_BY_PROJECT[project]).toContain(PREFERRED_AUDIENCE[project])
	})
})

describe('audience_numbers', () => {
	it("numbers a project's audiences from 1", () => {
		expect(audience_numbers('English')).toEqual([1, 2, 3, 4, 5])
		expect(audience_numbers('Swahili')).toEqual([1, 2, 3])
		expect(audience_numbers('Indonesian')).toEqual([1])
	})
})

describe('audience_name', () => {
	it("names a project's audience number", () => {
		expect(audience_name({ project: 'English', audience: 1 })).toBe('Churched Adults')
		expect(audience_name({ project: 'English', audience: 5 })).toBe('Literal - no implicit info')
		expect(audience_name({ project: 'Swahili', audience: 3 })).toBe('All Helps')
	})

	it.each([
		['zero', 0],
		['past the last audience', 6],
		['a fraction', 1.5],
	])('is undefined for %s', (_label, audience) => {
		expect(audience_name({ project: 'English', audience })).toBeUndefined()
	})
})

describe('audience_number', () => {
	it("numbers a project's audience name", () => {
		expect(audience_number({ project: 'English', name: 'Churched Adults' })).toBe(1)
		expect(audience_number({ project: 'Swahili', name: 'All Helps' })).toBe(3)
	})

	it('depends on the project', () => {
		expect(audience_number({ project: 'English', name: 'Unchurched Adults' })).toBe(2)
		expect(audience_number({ project: 'Indonesian', name: 'Unchurched Adults' })).toBe(1)
	})

	it('is undefined for a name the project does not have', () => {
		expect(audience_number({ project: 'English', name: 'All Helps' })).toBeUndefined()
		expect(audience_number({ project: 'English', name: '' })).toBeUndefined()
	})

	it('round-trips with audience_name', () => {
		for (const audience of audience_numbers('Tagalog')) {
			const name = audience_name({ project: 'Tagalog', audience })!
			expect(audience_number({ project: 'Tagalog', name })).toBe(audience)
		}
	})
})
