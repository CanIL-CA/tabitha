import { describe, expect, it } from 'vitest'
import { is_book_name, is_target_project, params } from './params'

describe('Route param matchers', () => {
	describe('integer matcher', () => {
		it('hands the route a number', () => {
			expect(params.integer['~standard'].validate('12')).toEqual({ value: 12 })
		})

		it.each(['abc', '12.3', '-5', '010'])('turns away %j', async param => {
			const result = await params.integer['~standard'].validate(param)
			expect(result.issues).toBeDefined()
		})
	})

	describe('valid_book matcher', () => {
		it('accepts valid book names', () => {
			expect(is_book_name('Genesis')).toBe(true)
			expect(is_book_name('1 Samuel')).toBe(true)
			expect(is_book_name('3 John')).toBe(true)
		})

		it('rejects invalid book strings', () => {
			expect(is_book_name('4 Kings')).toBe(false)
			expect(is_book_name('Book_123!')).toBe(false)
		})
	})

	describe('valid_project matcher', () => {
		it('accepts registered target-language projects', () => {
			expect(is_target_project('English')).toBe(true)
			expect(is_target_project('Swahili')).toBe(true)
			expect(is_target_project('Indonesian')).toBe(true)
			expect(is_target_project('Tagalog')).toBe(true)
		})

		it('rejects unregistered or malformed project names', () => {
			expect(is_target_project('Spanish')).toBe(false)
			expect(is_target_project('123')).toBe(false)
			expect(is_target_project('English_1')).toBe(false)
		})
	})
})
