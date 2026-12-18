import { expect, test } from '@tabitha/vite-config/playwright'

test('get all sources', async ({ request }) => {
	const response = await request.get('/')

	const sources = await response.json()

	expect(sources).toEqual([
		{ 'type': 'Bible' },
		{ 'type': 'GrammarIntroduction' },
		{ 'type': 'CommunityDevelopmentTexts' },
	])
})
