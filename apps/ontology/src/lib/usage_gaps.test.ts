import { describe, expect, it } from 'vitest'
import { usage_gaps } from './usage_gaps'

describe('usage_gaps', () => {
	const usages = ['modifies a noun', 'stands alone', 'follows a verb']

	it('answers every usage with never when nothing has been chosen', () => {
		expect(usage_gaps({ categories: [], usages, offset: 0 })).toEqual([
			{ slot: 0, value: 'never modifies a noun' },
			{ slot: 1, value: 'never stands alone' },
			{ slot: 2, value: 'never follows a verb' },
		])
	})

	it('leaves chosen usages alone and fills the holes between them', () => {
		const categories = ['always modifies a noun', undefined, 'sometimes follows a verb']
		expect(usage_gaps({ categories, usages, offset: 0 })).toEqual([{ slot: 1, value: 'never stands alone' }])
	})

	it('treats null, as read back from stored JSON, like a missing answer', () => {
		const categories = JSON.parse('["always modifies a noun", null, null]')
		expect(usage_gaps({ categories, usages, offset: 0 }).map(gap => gap.slot)).toEqual([1, 2])
	})

	it('skips the leading semantic category when usages are offset', () => {
		const categories = ['Quality', 'always modifies a noun']
		expect(usage_gaps({ categories, usages, offset: 1 })).toEqual([
			{ slot: 2, value: 'never stands alone' },
			{ slot: 3, value: 'never follows a verb' },
		])
	})

	it('has nothing to fill when every usage is answered', () => {
		const categories = usages.map(usage => `sometimes ${usage}`)
		expect(usage_gaps({ categories, usages, offset: 0 })).toEqual([])
	})
})
