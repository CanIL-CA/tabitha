import { expect, test } from '@tabitha/vite-config/playwright'

test('get all verses of Psalm 119', async ({ request }) => {
	const response = await request.get('/Bible/Psalms/119')

	const verses = await response.json()

	expect(verses).toHaveLength(176)

	expect(verses).toContainEqual({
		id_tertiary: 21,
	})
})
