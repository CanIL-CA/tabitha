import { expect, test } from '@tabitha/vite-config/playwright'

const JSON_HEADERS = { 'content-type': 'application/json' }

for (const path of ['/search', '/protected/concept/create/submit', '/protected/concept/update/submit']) {
	test(`POST ${path} rejects a body that isn't JSON`, async ({ request }) => {
		const response = await request.post(path, { data: 'love', headers: JSON_HEADERS })

		expect(response.status()).toBe(400)
	})

	test(`POST ${path} rejects a body that isn't an object`, async ({ request }) => {
		const response = await request.post(path, { data: 'null', headers: JSON_HEADERS })

		expect(response.status()).toBe(400)
	})
}

for (const path of ['/protected/concept/create/submit', '/protected/concept/update/submit']) {
	test(`POST ${path} rejects a concept without its stem, sense and part of speech`, async ({ request }) => {
		const response = await request.post(path, { data: { gloss: 'to feel deep affection' } })

		expect(response.status()).toBe(400)
	})
}
