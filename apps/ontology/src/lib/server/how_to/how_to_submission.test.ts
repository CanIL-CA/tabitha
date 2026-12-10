import { describe, expect, it } from 'vitest'
import { parse_how_to_deletion, parse_how_to_submission } from './how_to_submission'

const VALID_BODY = {
	stem: ' fellowship ',
	sense: '',
	part_of_speech: 'Noun',
	structure: 'X has fellowship with Y',
	pairing: '',
	explication: 'X and Y spend time together',
	notes: '',
}

describe('parse_how_to_submission', () => {
	it('accepts a new entry, trimming its stem and dropping fields the form never sends', () => {
		expect(parse_how_to_submission({ ...VALID_BODY, ontology_status: 'approved', level: 2 })).toEqual({ ...VALID_BODY, stem: 'fellowship' })
	})

	it("keeps the suggester's comment", () => {
		expect(parse_how_to_submission({ ...VALID_BODY, comment: 'Genesis 9:9 uses it this way' })).toMatchObject({ comment: 'Genesis 9:9 uses it this way' })
	})

	it('leaves the comment out when none is sent', () => {
		expect(parse_how_to_submission(VALID_BODY)).not.toHaveProperty('comment')
	})

	it('keeps the id of the entry being edited', () => {
		expect(parse_how_to_submission({ ...VALID_BODY, id: 12 })).toMatchObject({ id: 12 })
	})

	it('accepts a part of speech outside the Ontology list, as the Sheet had (e.g. Phrase)', () => {
		expect(parse_how_to_submission({ ...VALID_BODY, part_of_speech: 'Phrase' })).toMatchObject({ part_of_speech: 'Phrase' })
	})

	it('accepts a suggested pairing for a term with a sense', () => {
		expect(parse_how_to_submission({ ...VALID_BODY, sense: 'A', pairing: 'friendship' })).toMatchObject({ pairing: 'friendship' })
	})

	it.each([
		['a body that is not an object', [VALID_BODY]],
		['a suggested pairing for an unused term', { ...VALID_BODY, pairing: 'friendship' }],
		['a missing field', { ...VALID_BODY, notes: undefined }],
		['an empty stem', { ...VALID_BODY, stem: '  ' }],
		['a lowercase sense', { ...VALID_BODY, sense: 'a' }],
		['a two-letter sense', { ...VALID_BODY, sense: 'AB' }],
		['an id that is not a whole number', { ...VALID_BODY, id: '12' }],
		['a comment that is not text', { ...VALID_BODY, comment: 3 }],
	])('rejects %s', (_, body) => {
		expect(parse_how_to_submission(body)).toHaveProperty('problem')
	})
})

describe('parse_how_to_deletion', () => {
	it('accepts a whole-number id', () => {
		expect(parse_how_to_deletion({ id: 3 })).toEqual({ id: 3 })
	})

	it("keeps the suggester's comment", () => {
		expect(parse_how_to_deletion({ id: 3, comment: 'Duplicates the agreement entry' })).toEqual({ id: 3, comment: 'Duplicates the agreement entry' })
	})

	it.each([
		['a missing id', {}],
		['an id as text', { id: '3' }],
		['a body that is not an object', null],
		['a comment that is not text', { id: 3, comment: ['why'] }],
	])('rejects %s', (_, body) => {
		expect(parse_how_to_deletion(body)).toHaveProperty('problem')
	})
})
