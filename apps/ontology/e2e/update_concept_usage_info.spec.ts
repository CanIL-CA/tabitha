import { expect, test, wait_for_hydration } from '@tabitha/vite-config/playwright'

// a concept with no usage information stored starts the form with no categories at all
test('usages left unclicked on an edit are saved as never', async ({ page }) => {
	await page.goto('/protected/concept/update?concept=and-E-Conjunction')
	await wait_for_hydration({ page })

	const noun_phrases = page.getByRole('radiogroup', { name: 'used to conjoin Noun Phrases', exact: true })
	await noun_phrases.getByRole('radio', { name: 'Sometimes' }).check()

	// the request is read and then dropped, so the test doesn't change the concept
	const submitted = new Promise<{ categories: (string | null)[] }>(resolve => {
		void page.route('**/protected/concept/update/submit', route => {
			resolve(route.request().postDataJSON())
			return route.abort('internetdisconnected')
		})
	})

	await page.getByRole('button', { name: 'Save' }).click()

	const { categories } = await submitted
	expect(categories).toEqual([
		'never used to conjoin Clauses',
		'sometimes used to conjoin Noun Phrases',
		'never used to conjoin Adjective Phrases',
		'never used to conjoin Adverb Phrases',
	])
})
