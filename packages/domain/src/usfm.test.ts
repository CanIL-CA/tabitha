import { describe, expect, test } from 'vitest'
import { BIBLE_BOOKS } from './source'
import { BOOK_NAME_BY_USFM_CODE, USFM_BOOK_CODES, USFM_VERSE_MARKER_REGEX } from './usfm'

describe('USFM_VERSE_MARKER_REGEX', () => {
	test('matches verse tokens', () => {
		const text = '\\c 1 \\v 1 In the beginning \\v 2 was the Word'
		const matches = text.match(USFM_VERSE_MARKER_REGEX)
		expect(matches).toEqual(['\\v 1', '\\v 2'])
	})
})

describe('USFM_BOOK_CODES', () => {
	test('maps canonical book names to USFM codes', () => {
		expect(USFM_BOOK_CODES['Genesis']).toBe('GEN')
		expect(USFM_BOOK_CODES['Matthew']).toBe('MAT')
		expect(USFM_BOOK_CODES['Revelation']).toBe('REV')
		expect(Object.keys(USFM_BOOK_CODES)).toHaveLength(66)
	})

	// Guards against the two book-name lists drifting apart. A key that isn't a canonical
	// BIBLE_BOOKS name looks harmless but silently resolves to `undefined` at every call
	// site -- which is exactly what the 'Song of Songs' spelling used to do.
	test('every key is a canonical BIBLE_BOOKS name', () => {
		const canonical_names = Object.values(BIBLE_BOOKS)
		expect(Object.keys(USFM_BOOK_CODES).toSorted()).toEqual(canonical_names.toSorted())
	})

	test('uses the Song of Solomon spelling our services resolve', () => {
		expect(USFM_BOOK_CODES['Song of Solomon']).toBe('SNG')
		expect(USFM_BOOK_CODES['Song of Songs']).toBeUndefined()
	})
})

describe('BOOK_NAME_BY_USFM_CODE', () => {
	test('round-trips every entry in USFM_BOOK_CODES', () => {
		for (const [book_name, code] of Object.entries(USFM_BOOK_CODES)) {
			expect(BOOK_NAME_BY_USFM_CODE[code]).toBe(book_name)
		}
		expect(Object.keys(BOOK_NAME_BY_USFM_CODE)).toHaveLength(66)
	})
})
