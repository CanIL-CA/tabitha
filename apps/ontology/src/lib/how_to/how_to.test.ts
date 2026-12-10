import { describe, expect, it } from 'vitest'
import { EMPTY_HOW_TO_FIELDS, apply_how_to_data, can_approve_how_to_change, create_how_to_data, delete_how_to_data, diff_how_to_fields, format_how_to_term, how_to_field_labels, is_unused_term, same_how_to_term } from './how_to'
import type { HowToChange, HowToFields } from '#lib/types.js'

const ALTAR: HowToFields = {
	stem: 'altar',
	sense: 'A',
	part_of_speech: 'Noun',
	structure: 'altar of God',
	pairing: '',
	explication: 'structure of God _optionalButImportant',
	notes: '',
}

function change({ suggested, approved, rejected = false }: { suggested: boolean, approved: boolean, rejected?: boolean }): HowToChange {
	const workflow = { id: 1, name: 'Craig', date: new Date('2026-12-08') }
	return {
		id: 1,
		how_to_id: 1,
		entry: { stem: 'altar', sense: 'A', part_of_speech: 'Noun', structure: 'altar of God' },
		action: 'update',
		data: {},
		suggested_by: suggested ? workflow : null,
		approved_by: approved ? workflow : null,
		rejected_by: rejected ? workflow : null,
	}
}

describe('diff_how_to_fields', () => {
	it('records only the fields that changed, with their old and new values', () => {
		const submitted = { ...ALTAR, structure: 'altar of God//Yahweh', notes: 'from Genesis' }

		expect(diff_how_to_fields({ submitted, current: ALTAR })).toEqual({
			structure: { old: 'altar of God', value: 'altar of God//Yahweh' },
			notes: { old: '', value: 'from Genesis' },
		})
	})

	it('records nothing when nothing changed', () => {
		expect(diff_how_to_fields({ submitted: { ...ALTAR }, current: ALTAR })).toEqual({})
	})
})

describe('same_how_to_term', () => {
	it('matches entries for the same term, whatever else differs', () => {
		expect(same_how_to_term({ a: ALTAR, b: { ...ALTAR, structure: 'altar of Baal' } })).toBe(true)
	})

	it.each([
		['stem', { ...ALTAR, stem: 'Altar' }],
		['sense', { ...ALTAR, sense: 'B' }],
		['part of speech', { ...ALTAR, part_of_speech: 'Verb' as const }],
	])('tells terms apart by %s', (_, other) => {
		expect(same_how_to_term({ a: ALTAR, b: other })).toBe(false)
	})
})

describe('apply_how_to_data', () => {
	it('gives an entry the new values of an edit, keeping the fields it left alone', () => {
		const data = diff_how_to_fields({ submitted: { ...ALTAR, pairing: 'temple' }, current: ALTAR })

		expect(apply_how_to_data({ current: ALTAR, data })).toEqual({ ...ALTAR, pairing: 'temple' })
	})

	it('builds a new entry from every field of a create', () => {
		expect(apply_how_to_data({ current: EMPTY_HOW_TO_FIELDS, data: create_how_to_data(ALTAR) })).toEqual(ALTAR)
	})
})

describe('delete_how_to_data', () => {
	it('keeps every field of the deleted entry', () => {
		const data = delete_how_to_data(ALTAR)

		expect(data.stem).toEqual({ old: 'altar', value: 'altar' })
		expect(Object.keys(data)).toHaveLength(Object.keys(ALTAR).length)
	})
})

describe('can_approve_how_to_change', () => {
	it('lets someone who can update concepts approve a waiting suggestion', () => {
		expect(can_approve_how_to_change({ change: change({ suggested: true, approved: false }), can_update: true })).toBe(true)
	})

	it.each([
		['without permission to update concepts', change({ suggested: true, approved: false }), false],
		['once it is approved', change({ suggested: true, approved: true }), true],
		['once it is rejected', change({ suggested: true, approved: false, rejected: true }), true],
		['for an edit that was applied directly', change({ suggested: false, approved: true }), true],
	])('refuses approval %s', (_, pending_change, can_update) => {
		expect(can_approve_how_to_change({ change: pending_change, can_update })).toBe(false)
	})
})

describe('is_unused_term', () => {
	it('takes a term with no sense to be one that is not in the Ontology', () => {
		expect(is_unused_term({ sense: '' })).toBe(true)
		expect(is_unused_term({ sense: 'A' })).toBe(false)
	})
})

describe('how_to_field_labels', () => {
	it("labels an unused term's fields as the how-to document does, and a complex term's as before", () => {
		expect(how_to_field_labels({ sense: '' })).toMatchObject({ stem: 'Unused term', explication: 'Suggestion', structure: 'Structure (word combination)' })
		expect(how_to_field_labels({ sense: 'A' })).toMatchObject({ stem: 'Complex term', explication: 'Explication' })
	})
})

describe('format_how_to_term', () => {
	it.each([
		[{ stem: 'disciple', sense: 'A', part_of_speech: 'Noun' as const }, 'disciple-A (Noun)'],
		[{ stem: 'fellowship', sense: '', part_of_speech: 'Noun' as const }, 'fellowship (Noun)'],
	])('shows %o as %s', (term, shown) => {
		expect(format_how_to_term(term)).toBe(shown)
	})
})
