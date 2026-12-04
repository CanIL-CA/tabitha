import { expect, test } from '@tabitha/vite-config/playwright'

const JSON_HEADERS = { 'content-type': 'application/json' }

test("POST /ai-assist/generate rejects a body that isn't JSON", async ({ request }) => {
	const response = await request.post('/ai-assist/generate', { data: 'Paul wrote a letter.', headers: JSON_HEADERS })

	expect(response.status()).toBe(400)
})

test("POST /ai-assist/generate rejects a body that isn't an object", async ({ request }) => {
	const response = await request.post('/ai-assist/generate', { data: 'null', headers: JSON_HEADERS })

	expect(response.status()).toBe(400)
})
