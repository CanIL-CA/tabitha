import { describe, expect, it } from 'vitest'
import { find_source_text } from './source'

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
