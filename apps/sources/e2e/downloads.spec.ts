import { expect, test } from '@tabitha/vite-config/playwright'

// CI's local R2 is empty, so these check what doesn't depend on which backups exist.

test("the footer leads a signed-out visitor to every source text's downloads", async ({ browser }) => {
	const anonymous = await browser.newContext({ storageState: { cookies: [], origins: [] } })
	const page = await anonymous.newPage()

	await page.goto('/lookup/features')
	await page.getByRole('link', { name: 'Sources downloads' }).click()

	await expect(page.getByRole('heading', { name: 'Sources downloads' })).toBeVisible()
	for (const name of ['Bible', 'Grammar Introduction', 'Community Development Texts']) {
		await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
	}
	await anonymous.close()
})

test('/downloads answers a JSON request with a list', async ({ request }) => {
	const response = await request.get('/downloads', { headers: { accept: 'application/json' } })

	expect(response.status()).toBe(200)
	expect(await response.json()).toBeInstanceOf(Array)
})
