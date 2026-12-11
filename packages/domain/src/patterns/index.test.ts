import { describe, expect, test } from 'vitest'
import {
	strip_jsonc_comments,
	is_iso_date,
	IS_CARDINAL_NUMBER,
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

	describe('Ontology patterns', () => {
		test('IS_CARDINAL_NUMBER matches stems written as numbers', () => {
			expect(IS_CARDINAL_NUMBER.test('12')).toBe(true)
			expect(IS_CARDINAL_NUMBER.test('2.5')).toBe(true)
			expect(IS_CARDINAL_NUMBER.test('twelve')).toBe(false)
			expect(IS_CARDINAL_NUMBER.test('12th')).toBe(false)
			expect(IS_CARDINAL_NUMBER.test('')).toBe(false)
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
