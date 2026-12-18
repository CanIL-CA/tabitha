import { expect, test } from '@tabitha/vite-config/playwright'

test('get all chapters of Psalms', async ({ request }) => {
	const response = await request.get('/Bible/Psalms')

	const chapters = await response.json()

	expect(chapters).toHaveLength(150)

	expect(chapters).toContainEqual({
		id_secondary: 121,
	})
})
