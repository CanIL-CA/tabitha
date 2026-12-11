import { describe, expect, test } from 'vitest'
import {
	concepts_match,
	format_concept_key,
	format_concept_sense,
	is_complex_level,
	is_simple_level,
	LEVEL_FUNCTION_WORD,
	LEVEL_NOT_IN_ONTOLOGY,
	normalize_wildcards,
	parse_concept_key,
	parse_concept_sense,
	strip_gloss_classifiers,
} from './ontology'

describe('is_simple_level', () => {
	test('levels 0 and 1 are simple', () => {
		expect(is_simple_level(0)).toBe(true)
		expect(is_simple_level(1)).toBe(true)
	})

	test('every other level is not simple', () => {
		for (const level of [2, 3, 4, LEVEL_NOT_IN_ONTOLOGY, LEVEL_FUNCTION_WORD]) {
			expect(is_simple_level(level)).toBe(false)
		}
	})
})

describe('is_complex_level', () => {
	test('levels 2 and 3 are complex', () => {
		expect(is_complex_level(2)).toBe(true)
		expect(is_complex_level(3)).toBe(true)
	})

	test('every other level is not complex', () => {
		for (const level of [0, 1, 4, LEVEL_NOT_IN_ONTOLOGY, LEVEL_FUNCTION_WORD]) {
			expect(is_complex_level(level)).toBe(false)
		}
	})
})

describe('ontology patterns & helpers', () => {
	test('concepts_match compares stem, sense, and part of speech', () => {
		const love = { stem: 'love', sense: 'A', part_of_speech: 'Verb' }
		expect(concepts_match({ a: love, b: { ...love } })).toBe(true)
		expect(concepts_match({ a: love, b: { ...love, stem: 'like' } })).toBe(false)
		expect(concepts_match({ a: love, b: { ...love, sense: 'B' } })).toBe(false)
		expect(concepts_match({ a: love, b: { ...love, part_of_speech: 'Noun' } })).toBe(false)
	})

	test('parse_concept_sense extracts stem and sense', () => {
		expect(parse_concept_sense('love-A')).toEqual({ stem: 'love', sense: 'A' })
		expect(parse_concept_sense('holy_spirit-Z')).toEqual({ stem: 'holy_spirit', sense: 'Z' })
	})

	test('parse_concept_sense needs a single uppercase sense letter', () => {
		expect(parse_concept_sense('love')).toBeNull()
		expect(parse_concept_sense('love-1')).toBeNull()
		expect(parse_concept_sense('love-a')).toBeNull()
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

	test('parse_concept_key reads from the right, since only the stem can have a hyphen', () => {
		expect(parse_concept_key('father-in-law-A-Noun')).toEqual({ stem: 'father-in-law', sense: 'A', part_of_speech: 'Noun' })
		expect(parse_concept_key('a-B-c-D-e')).toEqual({ stem: 'a-B-c', sense: 'D', part_of_speech: 'e' })
		expect(parse_concept_key('-A-B-Noun')).toEqual({ stem: '-A', sense: 'B', part_of_speech: 'Noun' })
		expect(parse_concept_key('  love-A-Verb  ')).toEqual({ stem: 'love', sense: 'A', part_of_speech: 'Verb' })
	})

	test('parse_concept_key needs a stem, an uppercase sense letter and a part of speech', () => {
		expect(parse_concept_key('-A-Noun')).toBeNull()
		expect(parse_concept_key('love-A-')).toBeNull()
		expect(parse_concept_key('love-a-Verb')).toBeNull()
		expect(parse_concept_key('love-AB-Verb')).toBeNull()
	})

	test('parse_concept_key stays linear on adversarial input', () => {
		const adversarial = 'x-A-'.repeat(20_000)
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

	test('format_concept_sense writes what parse_concept_sense reads', () => {
		expect(format_concept_sense({ stem: 'holy_spirit', sense: 'A' })).toBe('holy_spirit-A')
		expect(parse_concept_sense(format_concept_sense({ stem: 'love', sense: 'B' }))).toEqual({ stem: 'love', sense: 'B' })
	})

	test('format_concept_key writes what parse_concept_key reads', () => {
		const father_in_law = { stem: 'father-in-law', sense: 'A', part_of_speech: 'Noun' } as const
		expect(format_concept_key(father_in_law)).toBe('father-in-law-A-Noun')
		expect(parse_concept_key(format_concept_key(father_in_law))).toEqual(father_in_law)
	})
})
