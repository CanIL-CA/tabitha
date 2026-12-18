import { describe, expect, test } from 'vitest'
import { DEFAULTS } from '#lib/edit/default_entities.js'
import type { PageSourceEntity } from '#lib/types.js'
import { check_alternates } from './alternates'
import { open_clause, close_clause, structured, clause_with } from './test_entities'

describe('check_alternates', () => {
	test('accepts a literal alternate directly followed by a dynamic alternate', () => {
		const entities = structured([
			...clause_with({ 'Alternative Analysis': 'Literal Alternate' }),
			...clause_with({ 'Alternative Analysis': 'Dynamic Alternate' }),
		])
		expect(check_alternates({ source_entities: entities })).toEqual([])
	})

	test('flags a literal alternate with no following dynamic alternate', () => {
		const entities = structured([...clause_with({ 'Alternative Analysis': 'Literal Alternate' })])
		expect(check_alternates({ source_entities: entities })).toEqual([{
			check: 'alternate',
			entity_id: 0,
			feature_name: 'Alternative Analysis',
			value: 'Literal Alternate',
			expected: { direction: 'after', values: ['Dynamic Alternate'] },
		}])
	})

	test('flags a dynamic alternate with no preceding literal alternate', () => {
		const entities = structured([...clause_with({ 'Alternative Analysis': 'Dynamic Alternate' })])
		expect(check_alternates({ source_entities: entities }).map(({ expected }) => expected.direction)).toEqual(['before'])
	})

	test('requires each numbered alternate to follow the one before it, but not to be followed', () => {
		const entities = structured([
			...clause_with({ 'Alternative Analysis': 'Primary Analysis' }),
			...clause_with({ 'Alternative Analysis': 'First Alternative Analysis' }),
			...clause_with({ 'Alternative Analysis': 'Second Alternative Analysis' }),
		])
		expect(check_alternates({ source_entities: entities })).toEqual([])
	})

	test('flags a second alternate that does not directly follow the first', () => {
		const entities = structured([
			...clause_with({ 'Alternative Analysis': 'Primary Analysis' }),
			...clause_with({ 'Alternative Analysis': 'Not Applicable' }),
			...clause_with({ 'Alternative Analysis': 'First Alternative Analysis' }),
			...clause_with({ 'Alternative Analysis': 'Third Alternative Analysis' }),
		])
		const flagged = check_alternates({ source_entities: entities }).map(({ entity_id, value }) => [entity_id, value])
		expect(flagged).toEqual([[0, 'Primary Analysis'], [4, 'First Alternative Analysis'], [6, 'Third Alternative Analysis']])
	})

	test('does not treat clauses with a format marker between them as adjacent', () => {
		const format_marker: PageSourceEntity = { ...DEFAULTS.EMPTY, category: 'Format Marker', value: 'Paragraph' }
		const entities = structured([
			...clause_with({ 'Alternative Analysis': 'Biblical Units' }),
			format_marker,
			...clause_with({ 'Alternative Analysis': 'Contemporary Units' }),
		])
		const flagged = check_alternates({ source_entities: entities }).map(({ entity_id, expected }) => [entity_id, expected.direction])
		expect(flagged).toEqual([[0, 'after'], [3, 'before']])
	})

	test('does not pair clauses that are not siblings', () => {
		const entities = structured([
			open_clause({ 'Alternative Analysis': 'Literal Alternate' }),
			...clause_with({ 'Alternative Analysis': 'Dynamic Alternate' }),
			close_clause(),
		])
		const flagged = check_alternates({ source_entities: entities }).map(({ entity_id, expected }) => [entity_id, expected.direction])
		expect(flagged).toEqual([[0, 'after'], [1, 'before']])
	})

	test('requires an equivalent statement after any rhetorical question value', () => {
		const paired = structured([
			...clause_with({ 'Rhetorical Question': "Yes-No Question Expects 'No'" }),
			...clause_with({ 'Rhetorical Question': 'Equivalent Statement' }),
		])
		expect(check_alternates({ source_entities: paired })).toEqual([])

		const unpaired = structured([...clause_with({ 'Rhetorical Question': 'Content Rhetorical Question' })])
		expect(check_alternates({ source_entities: unpaired })).toHaveLength(1)
	})

	test('leaves Not Applicable rhetorical questions alone', () => {
		const entities = structured([...clause_with({ 'Rhetorical Question': 'Not Applicable' })])
		expect(check_alternates({ source_entities: entities })).toEqual([])
	})

	describe('vocabulary alternates', () => {
		const COMPLEX = (position: string) => `${position} Sentence - Complex Vocabulary Alternate`
		const SIMPLE = (position: string) => `${position} Sentence - Simple Vocabulary Alternate`

		const flagged_for = (values: string[]) => {
			const entities = structured(values.flatMap(value => clause_with({ 'Vocabulary Alternate': value })))
			return check_alternates({ source_entities: entities }).map(({ entity_id, expected }) => [entity_id / 2, expected.direction])
		}

		test('accepts a single complex clause followed by a single simple clause', () => {
			expect(flagged_for([COMPLEX('Single'), SIMPLE('Single')])).toEqual([])
		})

		test('accepts a full sequence for each version', () => {
			const values = [COMPLEX('First'), COMPLEX('Coordinate'), COMPLEX('Last'), SIMPLE('First'), SIMPLE('Coordinate'), SIMPLE('Last')]
			expect(flagged_for(values)).toEqual([])
		})

		test('accepts any number of simple clauses for a complex clause, and the reverse', () => {
			expect(flagged_for([COMPLEX('Single'), SIMPLE('First'), SIMPLE('Last')])).toEqual([])
			expect(flagged_for([COMPLEX('First'), COMPLEX('Last'), SIMPLE('Single')])).toEqual([])
		})

		test('accepts several versions one after another', () => {
			const values = [COMPLEX('Single'), SIMPLE('Single'), COMPLEX('First'), COMPLEX('Last'), SIMPLE('Single')]
			expect(flagged_for(values)).toEqual([])
		})

		test('flags a complex clause with no simple clause after it', () => {
			expect(flagged_for([COMPLEX('Single')])).toEqual([[0, 'after']])
		})

		test('flags a simple clause with no complex clause before it', () => {
			expect(flagged_for([SIMPLE('Single')])).toEqual([[0, 'before']])
			expect(flagged_for([SIMPLE('First'), SIMPLE('Last')])).toEqual([[0, 'before']])
		})

		test('expects a first complex clause to be followed by more of the same version', () => {
			expect(flagged_for([COMPLEX('First'), SIMPLE('Single')])).toEqual([[0, 'after'], [1, 'before']])
		})

		test('expects a last complex clause to be preceded by the rest of its version', () => {
			expect(flagged_for([COMPLEX('Last'), SIMPLE('Single')])).toEqual([[0, 'before']])
			expect(flagged_for([COMPLEX('Coordinate'), COMPLEX('Last'), SIMPLE('Single')])).toEqual([[0, 'before']])
		})

		test('does not allow a version to continue with a clause of the other version', () => {
			expect(flagged_for([COMPLEX('First'), SIMPLE('Coordinate'), SIMPLE('Last')]).length).toBeGreaterThan(0)
		})
	})
})
