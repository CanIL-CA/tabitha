import { expect, test, wait_for_hydration } from '@tabitha/vite-config/playwright'
import type { BrowserContext } from '@playwright/test'
import { sign_in_as } from './support/sign_in'

// The suggester is a second, lower-privileged identity; the default `page` fixture is the suite's
// fully-authorized fixture user, who reviews (see e2e/README.md).
async function sign_in_suggester({ browser_context, email }: { browser_context: BrowserContext, email: string }) {
	await sign_in_as({ context: browser_context, email, permissions: ['PROTECTED_ACCESS'] })
	return browser_context.newPage()
}

test('a reviewer can reject a concept suggestion with a reason that only signed-in users see, and History leaves it out', async ({ page, browser }) => {
	const suggester_email = `e2e-rejected-suggester-${Date.now()}@tabitha.local`
	const gloss = `rejected gloss ${Date.now()}`
	const reason = `Joy-A already covers this (Luke 2:10) ${Date.now()}`

	// joy-A-Noun, not love-A-Verb: other specs assume love-A-Verb has no pending changes of its own
	const suggester_context = await browser.newContext()
	const suggester_page = await sign_in_suggester({ browser_context: suggester_context, email: suggester_email })
	await suggester_page.goto('/protected/concept/update?concept=joy-A-Noun')
	// Clicking before hydration finishes silently no-ops -- the SSR'd button has no handler attached yet.
	await wait_for_hydration({ page: suggester_page })
	await suggester_page.locator('textarea[name="gloss"]').fill(gloss)
	await suggester_page.getByRole('button', { name: 'Save' }).click()
	await expect(suggester_page.getByText(/pending in the changes queue/i)).toBeVisible()
	await suggester_context.close()

	// What the public History page is sent, whether or not its first batch of rows shows this change
	const history_data = async () => (await page.request.get('/history/__data.json')).text()
	expect(await history_data()).toContain(gloss)

	await page.goto('/protected/changes?status=pending')
	await wait_for_hydration({ page })
	const row = page.locator('tr', { hasText: gloss })
	await row.getByRole('button', { name: 'Reject' }).click()

	const dialog = page.getByRole('dialog')
	const reason_box = dialog.getByRole('textbox', { name: 'Reason (optional)' })
	await expect(reason_box).toBeFocused()
	await reason_box.fill(reason)
	await dialog.getByRole('button', { name: 'Reject' }).click()

	// A rejected suggestion is no longer pending, and focus moves to the outcome since its Reject button is gone
	await expect(dialog).toHaveCount(0)
	await expect(row).toHaveCount(0)
	await expect(page.getByRole('status').filter({ hasText: 'Rejected the suggestion for joy-A (Noun).' })).toBeFocused()

	await page.goto('/protected/changes?status=rejected')
	await expect(row.getByText('Rejected', { exact: true })).toBeVisible()
	await expect(row.getByText(reason)).toBeVisible()
	await expect(row.getByRole('button', { name: 'Approve' })).toHaveCount(0)

	// The public History page leaves rejected suggestions out
	expect(await history_data()).not.toContain(gloss)
})

test("a reviewer sees a how-to suggester's comment and can reject the suggestion, and cancelling leaves it waiting", async ({ page, browser }) => {
	const suggester_email = `e2e-rejected-how-to-suggester-${Date.now()}@tabitha.local`
	const stem = `rejectedterm${Date.now()}`
	const comment = `Seen in Genesis 9:9 ${Date.now()}`

	const suggester_context = await browser.newContext()
	const suggester_page = await sign_in_suggester({ browser_context: suggester_context, email: suggester_email })
	const response = await suggester_page.request.post('/protected/how_to/submit', {
		data: { stem, sense: '', part_of_speech: 'Noun', structure: `X ${stem} Y`, pairing: '', explication: 'X and Y agree', notes: '', comment },
	})
	expect(response.ok()).toBe(true)
	await suggester_context.close()

	await page.goto('/protected/how_to/changes')
	await wait_for_hydration({ page })
	const row = page.locator('tr', { hasText: stem })
	await expect(row.getByText(comment)).toBeVisible()
	const reject_button = row.getByRole('button', { name: 'Reject' })

	await reject_button.click()
	await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
	await expect(page.getByRole('dialog')).toHaveCount(0)
	await expect(reject_button).toBeFocused()
	await expect(row.getByText('Awaiting approval')).toBeVisible()

	await reject_button.click()
	await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click()
	await expect(row.getByText('Rejected', { exact: true })).toBeVisible()
	// focus moves to the outcome, since the Reject button is gone
	await expect(page.getByRole('status').filter({ hasText: `Rejected the suggestion for ${stem}` })).toBeFocused()
	await expect(row.getByRole('button', { name: 'Approve' })).toHaveCount(0)
})
