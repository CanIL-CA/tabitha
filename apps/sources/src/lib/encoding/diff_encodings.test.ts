import { describe, expect, it } from 'vitest'
import { diff_phase_1_encoding, diff_semantic_encoding, simplify_semantic_token, unchanged_semantic_segments } from './diff_encodings'

const word = ({ features, value }: { features: string, value: string }) => `~\\wd ~\\tg N-${features}~\\lu ${value}`

describe('diff_semantic_encoding', () => {
	const God = word({ features: '1A', value: 'God' })
	const created = word({ features: '1B', value: 'created' })

	it('reports identical encodings as one unchanged segment', () => {
		const encoding = God + created

		expect(diff_semantic_encoding({ before: encoding, after: encoding })).toEqual([
			{ kind: 'same', tokens: [God, created] },
		])
	})

	it('shows a changed word as a removal followed by an addition', () => {
		const changed = word({ features: '2B', value: 'created' })

		expect(diff_semantic_encoding({ before: God + created, after: God + changed })).toMatchObject([
			{ kind: 'same', tokens: [God] },
			{ kind: 'removed', tokens: [created] },
			{ kind: 'added', tokens: [changed] },
		])
	})

	it('shows an inserted word without disturbing its neighbours', () => {
		expect(diff_semantic_encoding({ before: God, after: God + created })).toEqual([
			{ kind: 'same', tokens: [God] },
			{ kind: 'added', tokens: [created] },
		])
	})

	it('keeps the noun list apart from the last entity', () => {
		const closing_brace = '~\\wd ~\\tg ~\\lu }'

		expect(diff_semantic_encoding({ before: `${God}${closing_brace}~|AGod|Bearth||`, after: `${God}${closing_brace}~|AGod|Bsky||` })).toMatchObject([
			{ kind: 'same', tokens: [God, closing_brace] },
			{ kind: 'removed', tokens: ['~|AGod|Bearth||'] },
			{ kind: 'added', tokens: ['~|AGod|Bsky||'] },
		])
	})
})

describe('unchanged_semantic_segments', () => {
	it('splits an encoding into tokens that are all unchanged', () => {
		const God = word({ features: '1A', value: 'God' })

		expect(unchanged_semantic_segments(`${God}~|AGod|`)).toEqual([{ kind: 'same', tokens: [God, '~|AGod|'] }])
	})
})

describe('simplify_semantic_token', () => {
	it('shows the value followed by the feature codes', () => {
		expect(simplify_semantic_token(word({ features: '1A1SDAnS3NN........', value: 'earth' }))).toBe('earth N-1A1SDAnS3NN')
	})

	it('shows a boundary token with no feature codes as its value', () => {
		expect(simplify_semantic_token('~\\wd ~\\tg ~\\lu )')).toBe(')')
	})

	it('shows multi-word values whole', () => {
		expect(simplify_semantic_token(word({ features: '1A', value: '-Generic Genitive ' }))).toBe('-Generic Genitive N-1A')
	})

	it('leaves the noun list as it is', () => {
		expect(simplify_semantic_token('~|AGod|Bearth||')).toBe('~|AGod|Bearth||')
	})
})

describe('diff_phase_1_encoding', () => {
	it('diffs word by word', () => {
		const segments = diff_phase_1_encoding({ before: 'God created heaven', after: 'God made heaven' })

		expect(segments.map(({ kind }) => kind)).toEqual(['same', 'removed', 'added', 'same'])
		expect(segments[1].tokens).toEqual(['created'])
		expect(segments[2].tokens).toEqual(['made'])
	})
})

describe('diff_semantic_encoding close replacements', () => {
	const entity = ({ features, value }: { features: string, value: string }) => word({ features, value })
	const diff = ({ before, after }: { before: string[], after: string[] }) => diff_semantic_encoding({ before: before.join(''), after: after.join('') })

	it('marks the characters that changed when only the feature codes differ', () => {
		const segments = diff({
			before: [entity({ features: '1A9PDAnK3NN........', value: 'Christ' })],
			after: [entity({ features: '1A9SDAnK3NN........', value: 'Christ' })],
		})

		expect(segments[0].token_parts).toEqual([[
			{ text: 'Christ N-1A9', is_changed: false },
			{ text: 'P', is_changed: true },
			{ text: 'DAnK3NN', is_changed: false },
		]])
		expect(segments[1].token_parts).toEqual([[
			{ text: 'Christ N-1A9', is_changed: false },
			{ text: 'S', is_changed: true },
			{ text: 'DAnK3NN', is_changed: false },
		]])
	})

	it('marks the changed value when only the concept differs', () => {
		const segments = diff({
			before: [entity({ features: '1A', value: 'earth' })],
			after: [entity({ features: '1A', value: 'ground' })],
		})

		expect(segments[0].token_parts?.[0].some(({ is_changed }) => is_changed)).toBe(true)
		expect(segments[1].token_parts?.[0].map(({ text }) => text).join('')).toBe('ground N-1A')
	})

	it('leaves replacements that change both the value and the feature codes alone', () => {
		const segments = diff({
			before: [entity({ features: '1A', value: 'earth' })],
			after: [entity({ features: '2B', value: 'ground' })],
		})

		expect(segments.map(({ token_parts }) => token_parts)).toEqual([undefined, undefined])
	})

	it('leaves a replacement of one entity by several alone', () => {
		const segments = diff({
			before: [entity({ features: '1A', value: 'earth' })],
			after: [entity({ features: '1B', value: 'earth' }), entity({ features: '1C', value: 'sky' })],
		})

		expect(segments.map(({ token_parts }) => token_parts)).toEqual([undefined, undefined])
	})

	it('leaves plain insertions alone', () => {
		const segments = diff({ before: [], after: [entity({ features: '1A', value: 'earth' })] })

		expect(segments.map(({ token_parts }) => token_parts)).toEqual([undefined])
	})
})

describe('diff_semantic_encoding noun list changes', () => {
	const God = word({ features: '1A', value: 'God' })

	it('marks the characters that changed in the noun list', () => {
		const segments = diff_semantic_encoding({ before: `${God}~|AGod|Bearth||`, after: `${God}~|AGod|Bsky||` })

		expect(segments[1].token_parts).toEqual([[
			{ text: '~|AGod|B', is_changed: false },
			{ text: 'earth', is_changed: true },
			{ text: '||', is_changed: false },
		]])
		expect(segments[2].token_parts).toEqual([[
			{ text: '~|AGod|B', is_changed: false },
			{ text: 'sky', is_changed: true },
			{ text: '||', is_changed: false },
		]])
	})

	it('marks a noun list change even when the entities around it changed too much to mark', () => {
		const before = `${God}${word({ features: '1B', value: 'created' })}~|AGod|`
		const after = `${God}${word({ features: '2C', value: 'made' })}~|AGod|Bsky|`

		const segments = diff_semantic_encoding({ before, after })
		const removed_parts = segments.find(({ kind }) => kind === 'removed')?.token_parts

		expect(removed_parts?.[0]).toEqual([{ text: 'created N-1B', is_changed: false }])
		expect(removed_parts?.[1].some(({ is_changed }) => is_changed)).toBe(false)
	})

	it('still marks close entity replacements alongside a noun list change', () => {
		const before = `${God}${word({ features: '1B', value: 'created' })}~|AGod|`
		const after = `${God}${word({ features: '2B', value: 'created' })}~|AGod|Bsky|`

		const added_parts = diff_semantic_encoding({ before, after }).find(({ kind }) => kind === 'added')?.token_parts

		expect(added_parts?.[0].some(({ is_changed }) => is_changed)).toBe(true)
		expect(added_parts?.[1].some(({ is_changed }) => is_changed)).toBe(true)
	})
})
