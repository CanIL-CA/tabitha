import { describe, expect, it } from 'vitest'
import { parse_how_to_id, parse_how_to_submission } from './how_to_submission'

const VALID_BODY = {
	stem: ' fellowship ',
	sense: '',
	part_of_speech: 'Noun',
	structure: 'X has fellowship with Y',
	pairing: 'friendship',
	explication: 'X and Y spend time together',
	ontology_status: 'not used',
	level: -1,
	notes: '',
}

describe('parse_how_to_submission', () => {
	it('accepts a new entry, trimming its stem and dropping fields the form never sends', () => {
		expect(parse_how_to_submission({ ...VALID_BODY, unexpected: 'ignored' })).toEqual({ ...VALID_BODY, stem: 'fellowship' })
	})

	it('keeps the id of the entry being edited', () => {
		expect(parse_how_to_submission({ ...VALID_BODY, id: 12 })).toMatchObject({ id: 12 })
	})

	it('accepts a part of speech outside the Ontology list, as the Sheet had (e.g. Phrase)', () => {
		expect(parse_how_to_submission({ ...VALID_BODY, part_of_speech: 'Phrase' })).toMatchObject({ part_of_speech: 'Phrase' })
	})

	it.each([
		['a body that is not an object', [VALID_BODY]],
		['a missing field', { ...VALID_BODY, notes: undefined }],
		['an empty stem', { ...VALID_BODY, stem: '  ' }],
		['a lowercase sense', { ...VALID_BODY, sense: 'a' }],
		['a two-letter sense', { ...VALID_BODY, sense: 'AB' }],
		['an unknown ontology status', { ...VALID_BODY, ontology_status: 'maybe' }],
		['a level above 4', { ...VALID_BODY, level: 5 }],
		['a level as text', { ...VALID_BODY, level: '2' }],
		['an id that is not a whole number', { ...VALID_BODY, id: '12' }],
	])('rejects %s', (_, body) => {
		expect(parse_how_to_submission(body)).toHaveProperty('problem')
	})
})

describe('parse_how_to_id', () => {
	it('accepts a whole-number id', () => {
		expect(parse_how_to_id({ id: 3 })).toEqual({ id: 3 })
	})

	it.each([
		['a missing id', {}],
		['an id as text', { id: '3' }],
		['a body that is not an object', null],
	])('rejects %s', (_, body) => {
		expect(parse_how_to_id(body)).toHaveProperty('problem')
	})
})
