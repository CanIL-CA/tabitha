import { describe, expect, it } from 'bun:test'
import { newest_supported_compat_date, target_compat_date } from './compat_date'

const LOCKFILE_WITH_NESTED_OLDER_WORKERD = `
	"workerd": ["workerd@1.20261127.1", "", { "optionalDependencies": { "@cloudflare/workerd-darwin-64": "1.20261127.1" } }, "sha512-a"],
	"@cloudflare/vite-plugin/miniflare/workerd": ["workerd@1.20261123.1", "", {}, "sha512-b"],
	"@cloudflare/workerd-darwin-64": ["@cloudflare/workerd-darwin-64@1.20260101.1", "", {}, "sha512-c"],
`

describe('newest_supported_compat_date', () => {
	it('returns the oldest workerd date when the lockfile holds several', () => {
		expect(newest_supported_compat_date({ lockfile_text: LOCKFILE_WITH_NESTED_OLDER_WORKERD })).toBe('2026-11-23')
	})

	it('returns null when the lockfile has no workerd', () => {
		expect(newest_supported_compat_date({ lockfile_text: '"vite": ["vite@8.0.0"]' })).toBeNull()
	})
})

describe('target_compat_date', () => {
	it('caps today at the oldest workerd date', () => {
		expect(target_compat_date({ today: '2026-12-03', lockfile_text: LOCKFILE_WITH_NESTED_OLDER_WORKERD })).toEqual({ date: '2026-11-23', is_capped: true })
	})

	it('uses today when workerd is already at or past it', () => {
		expect(target_compat_date({ today: '2026-11-23', lockfile_text: LOCKFILE_WITH_NESTED_OLDER_WORKERD })).toEqual({ date: '2026-11-23', is_capped: false })
		expect(target_compat_date({ today: '2026-11-01', lockfile_text: LOCKFILE_WITH_NESTED_OLDER_WORKERD })).toEqual({ date: '2026-11-01', is_capped: false })
	})

	it('uses today when the lockfile has no workerd to cap by', () => {
		expect(target_compat_date({ today: '2026-12-03', lockfile_text: '' })).toEqual({ date: '2026-12-03', is_capped: false })
	})
})
