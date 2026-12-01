import { describe, expect, it } from 'vitest'
import { text_link } from './text_link.js'

describe('text_link', () => {
	it('puts the text in the text param of the editor link', () => {
		const link = text_link({ page_url: 'https://editor.tabitha.bible/', text: 'I(John) am happy' })

		expect(new URL(link).origin).toBe('https://editor.tabitha.bible')
		expect(new URL(link).searchParams.get('text')).toBe('I(John) am happy')
	})

	it('round-trips text with reserved characters and newlines', () => {
		const text = 'He said, [“Go & see”]?\n#1 = 100%'

		expect(new URL(text_link({ page_url: 'https://editor.tabitha.bible/', text })).searchParams.get('text')).toBe(text)
	})

	it('replaces the text of a link that already has one', () => {
		const link = text_link({ page_url: 'https://editor.tabitha.bible/?text=old', text: 'new' })

		expect(new URL(link).searchParams.getAll('text')).toEqual(['new'])
	})

	it('drops other query params and the hash', () => {
		const link = text_link({ page_url: 'https://editor.tabitha.bible/?utm=x#top', text: 'new' })

		expect([...new URL(link).searchParams.keys()]).toEqual(['text'])
		expect(new URL(link).hash).toBe('')
	})

	it('is the plain editor link when there is no text', () => {
		expect(text_link({ page_url: 'https://editor.tabitha.bible/?text=old', text: '' })).toBe('https://editor.tabitha.bible/')
	})
})
