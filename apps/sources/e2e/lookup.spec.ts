import { expect, test } from '@tabitha/vite-config/playwright'

const GENESIS_1_1 = { type: 'Bible', id_primary: 'Genesis', id_secondary: 1, id_tertiary: 1 }

for (const path of ['/lookup/status', '/lookup/encoded']) {
	test(`${path} answers a list of references`, async ({ request }) => {
		const response = await request.post(path, { data: [GENESIS_1_1] })

		expect(response.status()).toBe(200)
		expect(await response.json()).toEqual([expect.objectContaining({ reference: GENESIS_1_1 })])
	})

	test(`${path} rejects a body that isn't a list of references`, async ({ request }) => {
		const response = await request.post(path, { data: { references: [GENESIS_1_1] } })

		expect(response.status()).toBe(400)
	})

	test(`${path} rejects a body that isn't JSON`, async ({ request }) => {
		const response = await request.post(path, { data: 'Genesis 1:1', headers: { 'content-type': 'application/json' } })

		expect(response.status()).toBe(400)
	})
}
