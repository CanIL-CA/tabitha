import { describe, expect, it } from 'vitest'
import { parse_reference_number } from './params'

describe('parse_reference_number', () => {
	it.each([['1', 1], ['10', 10], ['119', 119]])('reads %j as the number %j', (param, expected) => {
		expect(parse_reference_number(param)).toBe(expected)
	})

	it.each(['ten', '', '010', '1e1', '1.5', '-1', '1a', '1-2', ' 1', '١'])('does not match %j, so the route 404s', param => {
		expect(parse_reference_number(param)).toBeUndefined()
	})
})
