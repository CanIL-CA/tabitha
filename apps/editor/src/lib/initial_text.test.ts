import { describe, expect, it } from 'vitest'
import { initial_text } from './initial_text.js'

describe('initial_text', () => {
	it('uses the linked text and runs the check, even when text was saved', () => {
		expect(initial_text({ url_text: 'linked', saved_text: 'saved' })).toEqual({ text: 'linked', run_check: true })
	})

	it('falls back to the saved text without a check when there is no link text', () => {
		expect(initial_text({ url_text: null, saved_text: 'saved' })).toEqual({ text: 'saved', run_check: false })
	})

	it('empties the box without a check when the link text is empty', () => {
		expect(initial_text({ url_text: '', saved_text: 'saved' })).toEqual({ text: '', run_check: false })
	})
})
