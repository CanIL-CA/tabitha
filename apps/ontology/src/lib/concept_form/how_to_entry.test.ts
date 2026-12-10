import { describe, expect, it } from 'vitest'
import { EMPTY_CONCEPT_HOW_TO_ENTRY, how_to_entry_allowed, is_empty_how_to_entry } from './how_to_entry'

const approver = { can_add: true, can_update: true }

describe('how_to_entry_allowed', () => {
	it('allows an approver adding a level 2 or 3 concept', () => {
		expect(how_to_entry_allowed({ permissions: approver, level: '2', is_editing_suggestion: false })).toBe(true)
		expect(how_to_entry_allowed({ permissions: approver, level: '3', is_editing_suggestion: false })).toBe(true)
	})

	it('refuses the levels that have no how-to entries', () => {
		for (const level of ['0', '1', '4']) {
			expect(how_to_entry_allowed({ permissions: approver, level, is_editing_suggestion: false })).toBe(false)
		}
	})

	it('refuses anyone who can only suggest one of the two changes', () => {
		expect(how_to_entry_allowed({ permissions: { can_add: true, can_update: false }, level: '2', is_editing_suggestion: false })).toBe(false)
		expect(how_to_entry_allowed({ permissions: { can_add: false, can_update: true }, level: '2', is_editing_suggestion: false })).toBe(false)
		expect(how_to_entry_allowed({ permissions: undefined, level: '2', is_editing_suggestion: false })).toBe(false)
	})

	it('refuses while editing a suggested concept, which stays a suggestion', () => {
		expect(how_to_entry_allowed({ permissions: approver, level: '2', is_editing_suggestion: true })).toBe(false)
	})
})

describe('is_empty_how_to_entry', () => {
	it('treats blank and whitespace-only fields as empty', () => {
		expect(is_empty_how_to_entry(EMPTY_CONCEPT_HOW_TO_ENTRY)).toBe(true)
		expect(is_empty_how_to_entry({ ...EMPTY_CONCEPT_HOW_TO_ENTRY, notes: '  \n' })).toBe(true)
	})

	it('sees any filled-in field', () => {
		expect(is_empty_how_to_entry({ ...EMPTY_CONCEPT_HOW_TO_ENTRY, pairing: 'son-in-law' })).toBe(false)
	})
})
