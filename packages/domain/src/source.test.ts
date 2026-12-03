import { describe, expect, it, test } from 'vitest'
import {
	BIBLE_BOOKS,
	find_source_text,
	get_grouping,
	group_primary_ids,
	list_primary_ids,
	primary_id_index,
	primary_id_name,
	PRIMARY_ID_GROUPINGS,
	SOURCE_PRIMARY_IDS_BY_INDEX,
	SOURCE_PRIMARY_IDS_BY_NAME,
	SOURCE_TEXT_NAMES,
	SOURCE_TEXTS,
	SOURCE_TEXTS_BY_INDEX,
	SOURCE_TEXTS_BY_NAME,
} from './source'

describe('source text tables', () => {
	test('SOURCE_TEXTS_BY_INDEX and SOURCE_TEXTS_BY_NAME mirror each other and cover every source text', () => {
		expect(Object.values(SOURCE_TEXTS_BY_INDEX).toSorted()).toEqual([...SOURCE_TEXTS].toSorted())
		expect(Object.keys(SOURCE_TEXTS_BY_NAME).toSorted()).toEqual([...SOURCE_TEXTS].toSorted())
		for (const [index, type] of Object.entries(SOURCE_TEXTS_BY_INDEX)) {
			expect(SOURCE_TEXTS_BY_NAME[type]).toBe(Number(index))
		}
	})

	test('every source text has a display name', () => {
		expect(Object.keys(SOURCE_TEXT_NAMES).toSorted()).toEqual([...SOURCE_TEXTS].toSorted())
	})

	test.each(SOURCE_TEXTS)('SOURCE_PRIMARY_IDS_BY_NAME inverts SOURCE_PRIMARY_IDS_BY_INDEX for %s, with numeric values', type => {
		const by_index = SOURCE_PRIMARY_IDS_BY_INDEX[type]
		const by_name = SOURCE_PRIMARY_IDS_BY_NAME[type]
		expect(Object.keys(by_name)).toHaveLength(Object.keys(by_index).length)
		for (const [index, name] of Object.entries(by_index)) {
			expect(by_name[name]).toBe(Number(index))
		}
	})
})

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

describe('primary_id_name', () => {
	test.each(SOURCE_TEXTS)('round-trips with primary_id_index for every %s primary id', type => {
		for (const id_primary of list_primary_ids(type)) {
			expect(primary_id_name({ type, index: primary_id_index({ type, id_primary }) })).toBe(id_primary)
		}
	})

	test('is undefined for an unknown index or source text', () => {
		expect(primary_id_name({ type: 'Bible', index: 0 })).toBeUndefined()
		expect(primary_id_name({ type: 'Bible', index: 67 })).toBeUndefined()
		expect(primary_id_name({ type: 'MissionsDocuments', index: 1 })).toBeUndefined()
	})
})

describe('PRIMARY_ID_GROUPINGS', () => {
	test('puts every Bible book in exactly one testament', () => {
		const ranges = Object.values(PRIMARY_ID_GROUPINGS.Bible ?? {})
		for (const index of Object.keys(BIBLE_BOOKS).map(Number)) {
			const containing = ranges.filter(([first, last]) => first <= index && index <= last)
			expect(containing, `book ${index}`).toHaveLength(1)
		}
	})
})

describe('group_primary_ids', () => {
	test('groups in definition order regardless of input order, keeping id order within a group', () => {
		const groups = group_primary_ids({ type: 'Bible', ids: ['John', 'Genesis', 'Acts', 'Exodus'] })
		expect([...groups]).toEqual([
			['Old Testament', ['Genesis', 'Exodus']],
			['New Testament', ['John', 'Acts']],
		])
	})

	test('puts ids outside every group last, under null', () => {
		const groups = group_primary_ids({ type: 'Bible', ids: ['Infected Eye', 'Matthew'] })
		expect([...groups]).toEqual([
			['New Testament', ['Matthew']],
			[null, ['Infected Eye']],
		])
	})

	test('leaves every id ungrouped for a source text without groups', () => {
		const ids = list_primary_ids('GrammarIntroduction')
		expect([...group_primary_ids({ type: 'GrammarIntroduction', ids })]).toEqual([[null, ids]])
	})

	test('is empty for no ids', () => {
		expect(group_primary_ids({ type: 'Bible', ids: [] }).size).toBe(0)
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
