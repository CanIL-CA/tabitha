import { expect, test } from '@tabitha/vite-config/playwright'

test('get data for Daniel 3:9', async ({ request }) => {
	const response = await request.get('/Bible/Daniel/3/9')

	const { type, id_primary, id_secondary, id_tertiary, phase_1_encoding, semantic_encoding } = await response.json()

	expect(type).toBe('Bible')
	expect(id_primary).toBe('Daniel')
	expect(id_secondary).toBe(3)
	expect(id_tertiary).toBe(9)
	expect(phase_1_encoding).toBeTruthy()
	expect(semantic_encoding).toBeTruthy()
})
