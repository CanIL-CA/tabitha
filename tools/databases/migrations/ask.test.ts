import { describe, expect, it } from 'bun:test'
import { is_yes } from './ask'

describe('is_yes', () => {
	it('accepts y and yes in any case, with a Windows line ending', () => {
		for (const answer of ['y', 'Y', 'yes', 'YES', 'y\r']) expect(is_yes(answer)).toBe(true)
	})

	it('treats anything else, a blank answer included, as no', () => {
		for (const answer of ['', '\r', 'n', 'no', 'yep']) expect(is_yes(answer)).toBe(false)
	})
})
