import { describe, expect, it } from 'vitest'
import { edit_curated_example_url } from './links.js'
import type { ConceptKey } from '@tabitha/types'

const GIVE: ConceptKey = { stem: 'give', sense: 'A', part_of_speech: 'Verb' }

describe('edit_curated_example_url', () => {
	it('names the concept and which of its examples', () => {
		expect(edit_curated_example_url({ concept: GIVE, index: 2 })).toBe('/protected/concept/curated_example?concept=give-A-Verb&replaces=2')
	})
})
