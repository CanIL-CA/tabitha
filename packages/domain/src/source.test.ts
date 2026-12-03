import { describe, expect, it, test } from 'vitest'
import { BIBLE_BOOKS, find_source_text, get_grouping, list_primary_ids, primary_id_index } from './source'

describe('find_source_text', () => {
	it.each([
		['Bible', 'Bible'],
		['bible', 'Bible'],
		['GRAMMARINTRODUCTION', 'GrammarIntroduction'],
		['communitydevelopmenttexts', 'CommunityDevelopmentTexts'],
	])('reads "%s" as %s', (type, expected) => {
		expect(find_source_text(type)).toBe(expected)
	})

	it.each([
		['an unregistered text', 'MissionsDocuments'],
		['a display name with a space', 'Grammar Introduction'],
		['a wildcard', '%'],
		['a prefix', 'Bib'],
		['nothing', ''],
	])('finds no source text for %s', (_label, type) => {
		expect(find_source_text(type)).toBeUndefined()
	})
})

describe('BIBLE_BOOKS', () => {
	test('maps book numbers to canonical book names', () => {
		expect(BIBLE_BOOKS[1]).toBe('Genesis')
		expect(BIBLE_BOOKS[9]).toBe('1 Samuel')
		expect(BIBLE_BOOKS[40]).toBe('Matthew')
		expect(BIBLE_BOOKS[66]).toBe('Revelation')
		expect(Object.keys(BIBLE_BOOKS)).toHaveLength(66)
	})
})

describe('primary_id_index', () => {
	test("is the primary id's number in its source text", () => {
		expect(primary_id_index({ type: 'Bible', id_primary: 'Genesis' })).toBe(1)
		expect(primary_id_index({ type: 'Bible', id_primary: 'John' })).toBe(43)
		expect(primary_id_index({ type: 'GrammarIntroduction', id_primary: 'Verbs' })).toBe(2)
	})

	test('sorts references in canonical order, not alphabetically', () => {
		const refs = [
			{ type: 'Bible', id_primary: 'John' },
			{ type: 'Bible', id_primary: 'Genesis' },
			{ type: 'Bible', id_primary: 'Amos' },
		]
		expect(refs.toSorted((a, b) => primary_id_index(a) - primary_id_index(b)).map(r => r.id_primary))
			.toEqual(['Genesis', 'Amos', 'John'])
	})

	test('is -1 for an unknown primary id or source text', () => {
		expect(primary_id_index({ type: 'Bible', id_primary: 'Infected Eye' })).toBe(-1)
		expect(primary_id_index({ type: 'MissionsDocuments', id_primary: 'Genesis' })).toBe(-1)
	})
})

describe('get_grouping', () => {
	test('classifies Bible books as Old or New Testament', () => {
		expect(get_grouping({ type: 'Bible', id_primary: 'Genesis' })).toBe('Old Testament')
		expect(get_grouping({ type: 'Bible', id_primary: 'Malachi' })).toBe('Old Testament')
		expect(get_grouping({ type: 'Bible', id_primary: 'Matthew' })).toBe('New Testament')
		expect(get_grouping({ type: 'Bible', id_primary: 'Revelation' })).toBe('New Testament')
	})

	test('is undefined for an unknown primary id', () => {
		expect(get_grouping({ type: 'Bible', id_primary: 'Infected Eye' })).toBeUndefined()
		expect(get_grouping({ type: 'Bible', id_primary: '' })).toBeUndefined()
	})

	test('is undefined for a source text without groupings', () => {
		expect(get_grouping({ type: 'CommunityDevelopmentTexts', id_primary: 'Infected Eye' })).toBeUndefined()
	})
})

describe('list_primary_ids', () => {
	test("lists a source text's primary ids in canonical order", () => {
		expect(list_primary_ids('Bible')).toEqual(Object.values(BIBLE_BOOKS))
		expect(list_primary_ids('GrammarIntroduction')).toEqual([
			'Nouns', 'Verbs', 'Adjectives', 'Adverbs', 'Adpositions',
			'Pronouns', 'Noun_Phrases', 'Clauses', 'Discourse', 'Theta_Grids',
		])
	})

	test('agrees with primary_id_index', () => {
		const ids = list_primary_ids('CommunityDevelopmentTexts')
		expect(ids.map(id_primary => primary_id_index({ type: 'CommunityDevelopmentTexts', id_primary }))).toEqual([1, 2, 3])
	})
})
