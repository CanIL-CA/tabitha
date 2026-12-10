import { describe, expect, it } from 'vitest'
import { parse_rejection_submission } from './rejection_submission'

describe('parse_rejection_submission', () => {
	it('keeps the reason as sent, for reject_change to trim', () => {
		expect(parse_rejection_submission({ reason: ' Already covered by peace-A. ' })).toEqual({ reason: ' Already covered by peace-A. ' })
	})

	it('accepts a rejection with no reason', () => {
		expect(parse_rejection_submission({})).toEqual({})
	})

	it('leaves out fields the Reject button does not send', () => {
		expect(parse_rejection_submission({ reason: 'No', status: 'approved' })).toEqual({ reason: 'No' })
	})

	it.each([
		{ problem: 'a reason that is not text', body: { reason: 42 } },
		{ problem: 'a body that is not an object', body: 'No' },
		{ problem: 'no body', body: null },
	])('refuses $problem', ({ body }) => {
		expect(parse_rejection_submission(body)).toHaveProperty('problem')
	})
})
