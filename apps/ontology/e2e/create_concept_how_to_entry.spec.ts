import { expect, test, wait_for_hydration } from '@tabitha/vite-config/playwright'
import { sign_in_as } from './support/sign_in'

// The default `page` fixture carries the suite's fully-authorized fixture user, an approver (see e2e/README.md)

function concept_body({ stem, level }: { stem: string, level: string }) {
	return { stem, sense: 'A', part_of_speech: 'Noun', level, gloss: '(complex) a test concept', brief_gloss: '', categories: [], curated_examples: '' }
}

const how_to = { structure: 'X Y', pairing: '', explication: 'X and Y together', notes: '' }

test('an approver adds a how-to entry with a new level 2 concept', async ({ page }) => {
	const stem = `howtoconcept${Date.now()}`

	await page.goto('/protected/concept/create')
	// a field filled before hydration finishes never reaches the debounced sense lookup
	await wait_for_hydration({ page })

	await page.locator('input[name="stem"]').fill(stem)
	await expect(page.locator('input[name="sense"]')).not.toHaveValue('')

	const how_to_entry = page.getByRole('group', { name: 'How-to entry' })
	await expect(how_to_entry).toHaveCount(0)

	await page.locator('select[name="level"]').selectOption('2')
	await how_to_entry.locator('input[name="how_to_structure"]').fill('X Y')
	await how_to_entry.locator('textarea[name="how_to_explication"]').fill('X and Y together')

	await page.getByRole('button', { name: 'Save' }).click()
	await expect(page.getByText(/your change is live now/i)).toBeVisible()

	const hints = await (await page.request.get(`/simplification_hints?complex_term=${stem}`)).json()
	expect(hints).toContainEqual(expect.objectContaining({ stem, sense: 'A', structure: 'X Y', explication: 'X and Y together' }))
})

test('a how-to entry for a level 1 concept is refused, and the concept is not added', async ({ request }) => {
	const stem = `howtolevelone${Date.now()}`

	const response = await request.post('/protected/concept/create/submit', { data: { ...concept_body({ stem, level: '1' }), how_to } })
	expect(response.status()).toBe(403)

	const senses = await (await request.get(`/protected/concept/create/senses?stem=${stem}&part_of_speech=Noun`)).json()
	expect(senses.senses).toEqual([])
})

test("a suggester doesn't see the how-to entry and can't send one", async ({ browser }) => {
	const stem = `howtosuggester${Date.now()}`
	const suggester_context = await browser.newContext()
	await sign_in_as({ context: suggester_context, email: `e2e-how-to-concept-suggester-${Date.now()}@tabitha.local`, permissions: ['PROTECTED_ACCESS'] })
	const suggester_page = await suggester_context.newPage()

	await suggester_page.goto('/protected/concept/create')
	await wait_for_hydration({ page: suggester_page })
	await suggester_page.locator('select[name="level"]').selectOption('2')
	await expect(suggester_page.getByRole('group', { name: 'How-to entry' })).toHaveCount(0)

	const response = await suggester_page.request.post('/protected/concept/create/submit', { data: { ...concept_body({ stem, level: '2' }), how_to } })
	expect(response.status()).toBe(403)

	await suggester_context.close()
})

test('editing a concept refuses a how-to entry', async ({ request }) => {
	const response = await request.post('/protected/concept/update/submit', { data: { ...concept_body({ stem: 'love', level: '1' }), part_of_speech: 'Verb', how_to } })

	expect(response.status()).toBe(400)
	expect((await response.json()).message).toMatch(/only be added with a new concept/)
})
