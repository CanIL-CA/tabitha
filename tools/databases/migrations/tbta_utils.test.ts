import { describe, expect, it } from 'bun:test'
import { is_newer_release } from './tbta_utils'

describe('is_newer_release', () => {
	it('spots a newer patch, minor or major release', () => {
		expect(is_newer_release({ candidate: 'v5.2.1', pinned: 'v5.2.0' })).toBe(true)
		expect(is_newer_release({ candidate: 'v5.3.0', pinned: 'v5.2.0' })).toBe(true)
		expect(is_newer_release({ candidate: 'v6.0.0', pinned: 'v5.2.0' })).toBe(true)
	})

	it('compares numerically, not as text', () => {
		expect(is_newer_release({ candidate: 'v5.10.0', pinned: 'v5.9.0' })).toBe(true)
	})

	it('is false for the pinned release and older ones', () => {
		expect(is_newer_release({ candidate: 'v5.2.0', pinned: 'v5.2.0' })).toBe(false)
		expect(is_newer_release({ candidate: 'v5.1.0', pinned: 'v5.2.0' })).toBe(false)
	})
})
