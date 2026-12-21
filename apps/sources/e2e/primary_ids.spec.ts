import { expect, test } from '@tabitha/vite-config/playwright'

test('get all books in the Bible', async ({ request }) => {
	const response = await request.get('/Bible')

	const books = await response.json()

	expect(books).toHaveLength(66)

	expect(books).toContainEqual({
		id_primary: '1 Timothy',
	})
})
