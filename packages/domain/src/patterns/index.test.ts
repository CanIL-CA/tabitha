import { describe, expect, test } from 'vitest'
import {
	strip_jsonc_comments,
	is_iso_date,
	CONCEPT_SENSE_REGEX,
	normalize_wildcards,
	parse_concept_sense,
	parse_concept_key,
	concepts_match,
	strip_gloss_classifiers,
	clean_trailing_slash,
} from './index'

describe('@tabitha/domain/patterns', () => {
	describe('JSONC patterns & helpers', () => {
		test('strip_jsonc_comments handles single-line comments', () => {
			const jsonc = '{\n  // Single line comment\n  "key": "value"\n}'
			const result = JSON.parse(strip_jsonc_comments(jsonc))
			expect(result).toEqual({ key: 'value' })
		})

		test('strip_jsonc_comments handles multi-line block comments', () => {
			const jsonc = '{\n  /* Multi-line\n   * Block\n   */\n  "key": "value"\n}'
			const result = JSON.parse(strip_jsonc_comments(jsonc))
			expect(result).toEqual({ key: 'value' })
		})

		test('strip_jsonc_comments handles inline comments and trailing commas', () => {
			const jsonc = '{\n  "key": "value", // inline note\n  "numbers": [1, 2, ],\n}'
			const result = JSON.parse(strip_jsonc_comments(jsonc))
			expect(result).toEqual({ key: 'value', numbers: [1, 2] })
		})

		test('strip_jsonc_comments leaves URLs inside strings intact', () => {
			const jsonc = `{\n  "proxy": "https://ontology.tabitha.bible/auth", // production's callback\n  "next": 1\n}`
			const result = JSON.parse(strip_jsonc_comments(jsonc))
			expect(result).toEqual({ proxy: 'https://ontology.tabitha.bible/auth', next: 1 })
		})

		test('strip_jsonc_comments leaves comment markers and escaped quotes inside strings intact', () => {
			const jsonc = '{\n  "glob": "src/**/*.ts", /* block */\n  "quote": "say \\"//hi\\"",\n  "commas": ",}"\n}'
			const result = JSON.parse(strip_jsonc_comments(jsonc))
			expect(result).toEqual({ glob: 'src/**/*.ts', quote: 'say "//hi"', commas: ',}' })
		})
	})

	describe('Date patterns & helpers', () => {
		test('is_iso_date validates correct YYYY-MM-DD dates', () => {
			expect(is_iso_date('2026-08-16')).toBe(true)
			expect(is_iso_date('1999-12-31')).toBe(true)
			expect(is_iso_date('2000-01-01')).toBe(true)
		})

		test('is_iso_date rejects invalid date formats', () => {
			expect(is_iso_date('2026-8-16')).toBe(false)
			expect(is_iso_date('08/16/2026')).toBe(false)
			expect(is_iso_date('2026-08-16T12:00:00Z')).toBe(false)
			expect(is_iso_date('invalid')).toBe(false)
		})
	})

	describe('Ontology patterns & helpers', () => {
		test('concepts_match compares stem, sense, and part of speech', () => {
			const love = { stem: 'love', sense: 'A', part_of_speech: 'Verb' }
			expect(concepts_match({ a: love, b: { ...love } })).toBe(true)
			expect(concepts_match({ a: love, b: { ...love, stem: 'like' } })).toBe(false)
			expect(concepts_match({ a: love, b: { ...love, sense: 'B' } })).toBe(false)
			expect(concepts_match({ a: love, b: { ...love, part_of_speech: 'Noun' } })).toBe(false)
		})

		test('CONCEPT_SENSE_REGEX matches valid concept-sense strings', () => {
			expect(CONCEPT_SENSE_REGEX.test('love-A')).toBe(true)
			expect(CONCEPT_SENSE_REGEX.test('grace-B')).toBe(true)
			expect(CONCEPT_SENSE_REGEX.test('holy_spirit-A')).toBe(true)
			expect(CONCEPT_SENSE_REGEX.test('love')).toBe(false)
			expect(CONCEPT_SENSE_REGEX.test('love-1')).toBe(false)
			expect(CONCEPT_SENSE_REGEX.test('love-a')).toBe(false)
		})

		test('parse_concept_sense extracts stem and sense', () => {
			expect(parse_concept_sense('love-A')).toEqual({ stem: 'love', sense: 'A' })
			expect(parse_concept_sense('holy_spirit-Z')).toEqual({ stem: 'holy_spirit', sense: 'Z' })
			expect(parse_concept_sense('invalid')).toBeNull()
		})

		test('normalize_wildcards converts * and # wildcards to %', () => {
			expect(normalize_wildcards('lov*')).toBe('lov%')
			expect(normalize_wildcards('gr#ce')).toBe('gr%ce')
			expect(normalize_wildcards('*peace#')).toBe('%peace%')
			expect(normalize_wildcards('plain')).toBe('plain')
		})

		test('parse_concept_key extracts stem, sense, and part of speech', () => {
			expect(parse_concept_key('love-A-Verb')).toEqual({ stem: 'love', sense: 'A', part_of_speech: 'Verb' })
			expect(parse_concept_key('grace-B-Noun')).toEqual({ stem: 'grace', sense: 'B', part_of_speech: 'Noun' })
			expect(parse_concept_key('holy_spirit-Z-Noun')).toEqual({ stem: 'holy_spirit', sense: 'Z', part_of_speech: 'Noun' })
			expect(parse_concept_key('love-A')).toBeNull()
			expect(parse_concept_key('invalid')).toBeNull()
		})

		test('parse_concept_key splits at the first <SENSE_LETTER> separator after a non-empty stem', () => {
			expect(parse_concept_key('father-in-law-A-Noun')).toEqual({ stem: 'father-in-law', sense: 'A', part_of_speech: 'Noun' })
			expect(parse_concept_key('a-B-c-D-e')).toEqual({ stem: 'a', sense: 'B', part_of_speech: 'c-D-e' })
			expect(parse_concept_key('-A-B-Noun')).toEqual({ stem: '-A', sense: 'B', part_of_speech: 'Noun' })
			expect(parse_concept_key('  love-A-Verb  ')).toEqual({ stem: 'love', sense: 'A', part_of_speech: 'Verb' })
			expect(parse_concept_key('love-A-')).toBeNull()
			expect(parse_concept_key('love-a-Verb')).toBeNull()
			expect(parse_concept_key('love-A-Ve\nrb')).toBeNull()
		})

		test('parse_concept_key stays linear on adversarial input', () => {
			const adversarial = `${'x-A-'.repeat(20_000)}\nx`
			const started = performance.now()
			expect(parse_concept_key(adversarial)).toBeNull()
			expect(performance.now() - started).toBeLessThan(100)
		})

		test('strip_gloss_classifiers removes dictionary tags', () => {
			expect(strip_gloss_classifiers('(universal primitive) to know')).toBe('to know')
			expect(strip_gloss_classifiers('(complex) father-in-law')).toBe('father-in-law')
			expect(strip_gloss_classifiers('(LDV) ancient')).toBe('ancient')
			expect(strip_gloss_classifiers('(inexplicable) unknown token')).toBe('unknown token')
			expect(strip_gloss_classifiers('regular gloss')).toBe('regular gloss')
		})
	})

	describe('URL patterns & helpers', () => {
		test('clean_trailing_slash strips single and multiple trailing slashes', () => {
			expect(clean_trailing_slash('http://localhost:5173/')).toBe('http://localhost:5173')
			expect(clean_trailing_slash('http://localhost:5173///')).toBe('http://localhost:5173')
			expect(clean_trailing_slash('http://localhost:5173')).toBe('http://localhost:5173')
			expect(clean_trailing_slash('/api/v1/')).toBe('/api/v1')
			expect(clean_trailing_slash('///')).toBe('')
		})

		test('clean_trailing_slash stays linear on adversarial input', () => {
			const adversarial = `${'/'.repeat(50_000)}x`
			const started = performance.now()
			expect(clean_trailing_slash(adversarial)).toBe(adversarial)
			expect(performance.now() - started).toBeLessThan(100)
		})
	})
})
