import { describe, expect, it } from 'bun:test'
import { escape_off_args } from './update_status'

describe('escape_off_args', () => {
	it("leaves the option out for a sqlite3 older than 3.50, which doesn't know it", () => {
		expect(escape_off_args('3.45.1 2024-01-30 16:01:20 e876e51a0ed5c5b3126f52e532044363a014bc594cfefa87ffb5b82257ccalt1 (64-bit)')).toEqual([])
	})

	it('turns escaping off from 3.50 on, where dumps would otherwise hold unistr() calls D1 rejects', () => {
		expect(escape_off_args('3.50.0 2025-05-29 14:26:00 dfc790f998f450d9c35e3ba1c8c89c17466cb559f87b0239e4aab9d34e28f742 (64-bit)')).toEqual(['--escape', 'off'])
		expect(escape_off_args('3.54.0 2026-04-09 12:25:13 8fa0e8f2bd1c8e25b7a0b8eb5e1c6fd6c32cd5a59f7b5fe9e0e28d5c3cb2ab56 (64-bit)')).toEqual(['--escape', 'off'])
	})
})
