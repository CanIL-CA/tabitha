import { expect, test } from '@tabitha/vite-config/playwright'

test('check API contract, e.g., /examples?concept=love-A&part_of_speech=Verb', async ({ request }) => {
	const response = await request.get('/examples?concept=love-A&part_of_speech=Verb')
	expect(response.status()).toBe(200)

	const matches = await response.json()
	expect(matches).toContainEqual({
		reference: {
			type: expect.any(String),
			id_primary: expect.any(String),
			id_secondary: expect.any(Number),
			id_tertiary: expect.any(Number),
		},
		context: expect.any(Object),
		book_status: expect.any(String),
	})
})

// The pinned Sources fixtures have love-A (Verb) in both the Bible and the Grammar Introduction
test('examples come from every source text, or from the one source names', async ({ request }) => {
	const types_of = async (url: string) => {
		const examples: { reference: { type: string } }[] = await (await request.get(url)).json()
		return new Set(examples.map(({ reference }) => reference.type))
	}

	expect(await types_of('/examples?concept=love-A&part_of_speech=Verb')).toEqual(new Set(['Bible', 'GrammarIntroduction']))
	expect(await types_of('/examples?concept=love-A&part_of_speech=Verb&source=GrammarIntroduction')).toEqual(new Set(['GrammarIntroduction']))
})

test('ensure missing required parameters return 400 Bad Request', async ({ request }) => {
	const bad_requests = [
		'/examples',
		'/examples?concept=love-A',
		'/examples?part_of_speech=Verb',
	]

	for (const bad_request of bad_requests) {
		const response = await request.get(bad_request)
		expect(response.status()).toBe(400)
	}
})

test('ensure call with non-existent concept returns empty array', async ({ request }) => {
	const response = await request.get('/examples?concept=nonexistentconcept-Z&part_of_speech=Verb')
	expect(response.status()).toBe(200)

	const matches = await response.json()
	expect(matches).toEqual([])
})
