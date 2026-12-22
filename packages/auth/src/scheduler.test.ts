import { describe, expect, it } from 'vitest'
import { is_scheduler_authorized } from './scheduler'

describe('is_scheduler_authorized', () => {
	it('accepts the expected bearer token', () => {
		expect(is_scheduler_authorized({ authorization_header: 'Bearer s3cret', expected_token: 's3cret' })).toBe(true)
	})

	it.each([
		['a wrong token', 'Bearer wrong!'],
		['a token of a different length', 'Bearer s3cret-and-more'],
		['a missing header', null],
		['the token without the Bearer scheme', 's3cret'],
	])('rejects %s', (_, authorization_header) => {
		expect(is_scheduler_authorized({ authorization_header, expected_token: 's3cret' })).toBe(false)
	})

	it.each([
		['unset', undefined],
		['empty', ''],
	])('rejects every request while the expected token is %s', (_, expected_token) => {
		expect(is_scheduler_authorized({ authorization_header: 'Bearer ', expected_token })).toBe(false)
		expect(is_scheduler_authorized({ authorization_header: null, expected_token })).toBe(false)
	})
})
