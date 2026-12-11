import { describe, expect, it } from 'vitest'
import type { Reference } from '@tabitha/types'
import { compare_by_reference, compare_references, is_reference_query, parse_reference, parse_reference_number } from './reference'

function reference(text: string): Reference {
	const [type, id_primary, id_secondary, id_tertiary] = text.split('|')
	return { type, id_primary, id_secondary: Number(id_secondary), id_tertiary: Number(id_tertiary) }
}

const as_text = (ref: Reference) => [ref.type, ref.id_primary, ref.id_secondary, ref.id_tertiary].join('|')

describe('compare_references', () => {
	it('orders by source text, then canonical book order, then chapter and verse as numbers', () => {
		const sorted = [
			'GrammarIntroduction|Nouns|1|1',
			'Bible|John|3|16',
			'Bible|Exodus|1|1',
			'Bible|Genesis|10|1',
			'Bible|Genesis|2|1',
			'Bible|Genesis|2|10',
			'Bible|Genesis|2|9',
		].map(reference).toSorted(compare_references).map(as_text)

		expect(sorted).toEqual([
			'Bible|Genesis|2|1',
			'Bible|Genesis|2|9',
			'Bible|Genesis|2|10',
			'Bible|Genesis|10|1',
			'Bible|Exodus|1|1',
			'Bible|John|3|16',
			'GrammarIntroduction|Nouns|1|1',
		])
	})

	it('is 0 for equal references', () => {
		expect(compare_references(reference('Bible|John|3|16'), reference('Bible|John|3|16'))).toBe(0)
	})
})

describe('compare_by_reference', () => {
	it('sorts objects by their reference', () => {
		const items = ['Bible|Mark|1|1', 'Bible|Genesis|1|1'].map(text => ({ reference: reference(text) }))
		expect(items.toSorted(compare_by_reference).map(item => item.reference.id_primary)).toEqual(['Genesis', 'Mark'])
	})
})

describe('parse_reference', () => {
	it('parses standard book, chapter, and verse', () => {
		const ref = parse_reference('Genesis 1:1')
		expect(ref).toEqual({
			type: 'Bible',
			id_primary: 'Genesis',
			id_secondary: 1,
			id_tertiary: 1,
		})
	})

	it('parses John 3:16 format', () => {
		const ref = parse_reference('John 3:16')
		expect(ref).toEqual({
			type: 'Bible',
			id_primary: 'John',
			id_secondary: 3,
			id_tertiary: 16,
		})
	})

	it('handles book with chapter only defaulting verse to 1', () => {
		const ref = parse_reference('Psalms 23')
		expect(ref).toEqual({
			type: 'Bible',
			id_primary: 'Psalms',
			id_secondary: 23,
			id_tertiary: 1,
		})
	})

	it('parses numbered book titles like 1 Corinthians 13:4', () => {
		const ref = parse_reference('1 Corinthians 13:4')
		expect(ref).toEqual({
			type: 'Bible',
			id_primary: '1 Corinthians',
			id_secondary: 13,
			id_tertiary: 4,
		})
	})

	it('handles leading and trailing whitespace', () => {
		const ref = parse_reference('  Matthew 5:7  ')
		expect(ref).toEqual({
			type: 'Bible',
			id_primary: 'Matthew',
			id_secondary: 5,
			id_tertiary: 7,
		})
	})

	it('defaults secondary and tertiary to 1 when only book name is provided', () => {
		const ref = parse_reference('Romans')
		expect(ref).toEqual({
			type: 'Bible',
			id_primary: 'Romans',
			id_secondary: 1,
			id_tertiary: 1,
		})
	})

	it.each([
		['john 1:2', 'Bible', 'John'],
		['1 sAmueL 1:1', 'Bible', '1 Samuel'],
		['NOUNS 1:1', 'GrammarIntroduction', 'Nouns'],
	])('fixes the primary_id capitalization: %s', (input, type, id_primary) => {
		expect(parse_reference(input)).toMatchObject({ type, id_primary })
	})

	it('collapses runs of whitespace', () => {
		expect(parse_reference('Song  of\tSolomon   2:1')).toEqual({
			type: 'Bible',
			id_primary: 'Song of Solomon',
			id_secondary: 2,
			id_tertiary: 1,
		})
	})

	it.each([
		["Kande's Story 1:2", 'CommunityDevelopmentTexts', "Kande's Story"],
		['Noun Phrases 1:1', 'GrammarIntroduction', 'Noun Phrases'],
	])('parses primary ids with apostrophes and spaces: %s', (input, type, id_primary) => {
		expect(parse_reference(input)).toMatchObject({ type, id_primary })
	})

	it.each([
		'\t' + '00'.repeat(20_000) + '!',
		'a' + ' '.repeat(40_000) + '!',
		'a1'.repeat(20_000) + '!',
	])('rejects long malformed input in linear time', input => {
		const started_at = performance.now()
		expect(parse_reference(input)).toBeUndefined()
		expect(performance.now() - started_at).toBeLessThan(50)
	})
})

describe('is_reference_query', () => {
	it.each(['Genesis 1:1', 'john 3:16', '1 Corinthians', 'Romans', 'Psalm 23'])('treats "%s" as a reference', input => {
		expect(is_reference_query(input)).toBe(true)
	})

	it.each(['God loved', 'the people of Israel', '"son of man"', '', '23'])('treats "%s" as a text search', input => {
		expect(is_reference_query(input)).toBe(false)
	})
})

describe('parse_reference_number', () => {
	it.each([['0', 0], ['1', 1], ['10', 10], ['119', 119]])('reads %j as the number %j', (param, expected) => {
		expect(parse_reference_number(param)).toBe(expected)
	})

	it.each(['ten', '', '010', '1e1', '1.5', '-1', '1a', '1-2', ' 1', '١'])('does not match %j, so the route 404s', param => {
		expect(parse_reference_number(param)).toBeUndefined()
	})
})
