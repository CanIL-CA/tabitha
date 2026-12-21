import { describe, expect, test } from 'vitest'
import { group_senses_by_concept } from '#lib/data/ontology_senses.js'
import type { ConceptKey } from '@tabitha/types'
import type { PageSourceEntity } from '#lib/types.js'
import { check_case_frames } from './case_frames'
import { open_clause, close_clause, open_phrase, close_phrase, word, structured, concept, sense, usage_categories, noun_phrase } from './test_entities'

describe('check_case_frames', () => {
	const GIVE = concept({ stem: 'give', part_of_speech: 'Verb' })
	const senses = group_senses_by_concept([
		sense({ concept: GIVE, categories: ['Agent-like', 'Patient-like', '', '', '', '', '(Beneficiary)', '', ''] }),
	])

	const clause_with_arguments = (roles: string[]): PageSourceEntity[] => [
		open_clause({ Type: 'Independent' }),
		open_phrase({ category: 'Verb Phrase' }),
		word({ category: 'Verb', concept: GIVE }),
		close_phrase(),
		...roles.flatMap(role => [open_phrase({ category: 'Noun Phrase', features: { 'Semantic Role': role } }), close_phrase()]),
		close_clause(),
	]

	test('accepts arguments matching the required categories, with optional ones absent', () => {
		const entities = structured(clause_with_arguments(['Most Agent-like', 'Most Patient-like']))
		expect(check_case_frames({ source_entities: entities, senses })).toEqual([])
	})

	test('accepts an optional category when it is present', () => {
		const entities = structured(clause_with_arguments(['Most Agent-like', 'Most Patient-like', 'Beneficiary']))
		expect(check_case_frames({ source_entities: entities, senses })).toEqual([])
	})

	test('flags a missing required argument and an unexpected one', () => {
		const entities = structured(clause_with_arguments(['Most Agent-like', 'Instrument']))
		expect(check_case_frames({ source_entities: entities, senses })).toEqual([{
			check: 'case_frame',
			reason: 'frame_mismatch',
			category: 'Verb',
			concept: GIVE,
			entity_id: 2,
			present: ['Agent-like', 'Instrument'],
			current_categories: ['Agent-like', 'Patient-like', '(Beneficiary)'],
			missing_required: ['Patient-like'],
			unexpected: ['Instrument'],
		}])
	})

	test('flags a verb with no ontology categories', () => {
		const entities = structured(clause_with_arguments(['Most Agent-like']))
		expect(check_case_frames({ source_entities: entities, senses: {} })).toEqual([
			{ check: 'case_frame', reason: 'no_categories', entity_ids: [2], category: 'Verb', concept: GIVE, present: ['Agent-like'] },
		])
	})

	test('reports a concept with no categories once per way it is used, listing every entity that uses it that way', () => {
		const entities = structured([...clause_with_arguments([]), ...clause_with_arguments([])])
		expect(check_case_frames({ source_entities: entities, senses: {} })).toEqual([
			{ check: 'case_frame', reason: 'no_categories', entity_ids: [2, 7], category: 'Verb', concept: GIVE, present: [] },
		])
	})

	test('reports a concept with no categories separately for each different set of arguments', () => {
		const entities = structured([
			...clause_with_arguments(['Most Agent-like']),
			...clause_with_arguments(['Most Agent-like']),
			...clause_with_arguments(['Most Agent-like', 'Most Patient-like']),
		])
		expect(check_case_frames({ source_entities: entities, senses: {} })).toMatchObject([
			{ reason: 'no_categories', entity_ids: [2, 9], present: ['Agent-like'] },
			{ reason: 'no_categories', entity_ids: [16], present: ['Agent-like', 'Patient-like'] },
		])
	})

	test('treats the same arguments in a different order as one way of using the concept', () => {
		const entities = structured([
			...clause_with_arguments(['Most Agent-like', 'Most Patient-like']),
			...clause_with_arguments(['Most Patient-like', 'Most Agent-like']),
		])
		expect(check_case_frames({ source_entities: entities, senses: {} })).toHaveLength(1)
	})

	describe('with a pairing', () => {
		const HAND_OVER = concept({ stem: 'hand over', part_of_speech: 'Verb' })

		const paired_verb_with_arguments = (roles: string[]): PageSourceEntity[] => {
			const unpaired = clause_with_arguments(roles)
			const paired = word({ category: 'Verb', concept: GIVE, pairing_concept: HAND_OVER, pairing_type: 'simple-complex' })
			return unpaired.map(entity => entity.category === 'Verb' ? paired : entity)
		}

		const issues_for_senses = ({ roles, pairing_categories }: { roles: string[]; pairing_categories: string[] }) =>
			check_case_frames({
				source_entities: structured(paired_verb_with_arguments(roles)),
				senses: group_senses_by_concept([
					sense({ concept: GIVE, categories: ['Agent-like', 'Patient-like', '', '', '', '', '(Beneficiary)', '', ''] }),
					sense({ concept: HAND_OVER, categories: pairing_categories }),
				]),
			})

		test('accepts a pairing whose concepts both match the arguments', () => {
			const pairing_categories = ['Agent-like', 'Patient-like', '', '', '', '', '', '', '']
			expect(issues_for_senses({ roles: ['Most Agent-like', 'Most Patient-like'], pairing_categories })).toEqual([])
		})

		test('flags only the pairing concept when its categories do not match', () => {
			const pairing_categories = ['Agent-like', 'Patient-like', 'State', '', '', '', '', '', '']
			expect(issues_for_senses({ roles: ['Most Agent-like', 'Most Patient-like'], pairing_categories })).toMatchObject([
				{ reason: 'frame_mismatch', concept: HAND_OVER, missing_required: ['State'] },
			])
		})

		test('flags a pairing concept with no categories, and a main concept with none', () => {
			const issues = issues_for_senses({ roles: ['Most Agent-like', 'Most Patient-like'], pairing_categories: [] })
			expect(issues).toMatchObject([{ reason: 'no_categories', concept: HAND_OVER }])

			const none_at_all = check_case_frames({ source_entities: structured(paired_verb_with_arguments([])), senses: {} })
			expect(none_at_all.map(({ concept }) => concept)).toEqual([GIVE, HAND_OVER])
		})
	})
})

describe('check_case_frames for words other than verbs', () => {
	const issues_for = ({ entities, concept: word_concept, categories }: { entities: PageSourceEntity[]; concept: ConceptKey; categories: string[] }) =>
		check_case_frames({ source_entities: structured(entities), senses: group_senses_by_concept([sense({ concept: word_concept, categories })]) })

	test.each(['Adjective', 'Adposition', 'Adverb', 'Conjunction'] as const)('flags a %s with no ontology categories', category => {
		const word_concept = concept({ stem: 'word', part_of_speech: category })
		const entities = [open_clause(), word({ category, concept: word_concept }), close_clause()]
		expect(issues_for({ entities, concept: word_concept, categories: [] })).toMatchObject([{ reason: 'no_categories', category }])
	})

	describe('conjunctions', () => {
		const AND = concept({ stem: 'and', part_of_speech: 'Conjunction' })
		const categories = usage_categories({ count: 4, frequencies: { 1: 'always' } })

		test('accepts a conjunction conjoining the phrases the ontology requires', () => {
			const entities = [open_clause(), open_phrase({ category: 'Noun Phrase' }), word({ category: 'Conjunction', concept: AND }), close_phrase(), close_clause()]
			expect(issues_for({ entities, concept: AND, categories })).toEqual([])
		})

		test('flags a conjunction used where the ontology says never and missing the one it always uses', () => {
			const entities = [open_clause(), word({ category: 'Conjunction', concept: AND }), close_clause()]
			expect(issues_for({ entities, concept: AND, categories })).toMatchObject([
				{ category: 'Conjunction', entity_id: 1, present: ['conjoin_clauses'], missing_required: ['conjoin_noun_phrases'], unexpected: ['conjoin_clauses'] },
			])
		})
	})

	describe('adverbs', () => {
		const QUICKLY = concept({ stem: 'quickly', part_of_speech: 'Adverb' })
		const categories = usage_categories({ count: 3, frequencies: { 0: 'sometimes' } })

		test('uses the parent of the adverb phrase to find what the adverb modifies', () => {
			const modifying_verb = [open_clause(), open_phrase({ category: 'Adverb Phrase' }), word({ category: 'Adverb', concept: QUICKLY }), close_phrase(), close_clause()]
			expect(issues_for({ entities: modifying_verb, concept: QUICKLY, categories })).toEqual([])

			const modifying_noun = [open_phrase({ category: 'Noun Phrase' }), open_phrase({ category: 'Adverb Phrase' }), word({ category: 'Adverb', concept: QUICKLY }), close_phrase(), close_phrase()]
			expect(issues_for({ entities: modifying_noun, concept: QUICKLY, categories })).toMatchObject([{ present: ['modify_noun_phrase'], unexpected: ['modify_noun_phrase'] }])
		})
	})

	describe('adpositions', () => {
		const IN = concept({ stem: 'in', part_of_speech: 'Adposition' })
		const adposition = word({ category: 'Adposition', concept: IN })

		test('treats a noun phrase directly in a clause as an adjunct phrase', () => {
			const entities = [open_clause(), open_phrase({ category: 'Noun Phrase' }), adposition, close_phrase(), close_clause()]
			const categories = usage_categories({ count: 3, frequencies: { 0: 'always' } })
			expect(issues_for({ entities, concept: IN, categories })).toEqual([])
		})

		test('treats a noun phrase within a noun phrase as a noun-noun phrase', () => {
			const entities = [open_phrase({ category: 'Noun Phrase' }), open_phrase({ category: 'Noun Phrase' }), adposition, close_phrase(), close_phrase()]
			const categories = usage_categories({ count: 3, frequencies: { 0: 'always' } })
			expect(issues_for({ entities, concept: IN, categories })).toMatchObject([{ present: ['noun_noun_phrase'], missing_required: ['adjunct_phrase'] }])
		})

		test('treats an adposition directly in a clause as introducing an adverbial clause', () => {
			const entities = [open_clause(), adposition, close_clause()]
			const categories = usage_categories({ count: 3, frequencies: { 2: 'sometimes' } })
			expect(issues_for({ entities, concept: IN, categories })).toEqual([])
		})
	})

	describe('adjectives', () => {
		const BIG = concept({ stem: 'big', part_of_speech: 'Adjective' })
		const with_semantic_category = (usages: string[]) => ['Generic', ...usages]
		const only = (index: number) => with_semantic_category(usage_categories({ count: 6, frequencies: { [index]: 'always' } }))

		// The Usage feature is deliberately set to the opposite of the structure, since only the structure should matter.
		const adjective_phrase = ({ parent, degree = 'No Degree', children = [] }: { parent: 'Noun Phrase' | 'Clause'; degree?: string; children?: PageSourceEntity[] }): PageSourceEntity[] => {
			const [open_parent, close_parent] = parent === 'Clause' ? [open_clause(), close_clause()] : [open_phrase({ category: 'Noun Phrase' }), close_phrase()]
			const misleading_usage = parent === 'Clause' ? 'Attributive' : 'Predicative'
			return [
				open_parent,
				open_phrase({ category: 'Adjective Phrase', features: { Usage: misleading_usage } }),
				word({ category: 'Adjective', concept: BIG, features: { Degree: degree } }),
				...children,
				close_phrase(),
				close_parent,
			]
		}

		test('detects attributive usage from an adjective phrase in a noun phrase', () => {
			expect(issues_for({ entities: adjective_phrase({ parent: 'Noun Phrase' }), concept: BIG, categories: only(0) })).toEqual([])
		})

		test('detects predicative usage without an argument from an adjective phrase in a clause', () => {
			expect(issues_for({ entities: adjective_phrase({ parent: 'Clause' }), concept: BIG, categories: only(1) })).toEqual([])
		})

		test('detects predicative usage with a nominal argument', () => {
			const entities = adjective_phrase({ parent: 'Clause', children: noun_phrase({ stem: 'king' }) })
			expect(issues_for({ entities, concept: BIG, categories: only(2) })).toEqual([])
		})

		test('skips an adjective phrase whose parent gives no structural usage', () => {
			const entities = [
				open_phrase({ category: 'Adjective Phrase' }),
				open_phrase({ category: 'Adjective Phrase' }),
				word({ category: 'Adjective', concept: BIG }),
				close_phrase(),
				close_phrase(),
			]
			expect(issues_for({ entities, concept: BIG, categories: only(0) })).toEqual([])
		})

		test('detects comparative usage alongside the phrase usage', () => {
			const entities = adjective_phrase({ parent: 'Noun Phrase', degree: 'Intensified Comparative' })
			const categories = with_semantic_category(usage_categories({ count: 6, frequencies: { 0: 'always', 5: 'always' } }))
			expect(issues_for({ entities, concept: BIG, categories })).toEqual([])
		})

		test('flags an adjective whose usage the ontology never allows', () => {
			const entities = adjective_phrase({ parent: 'Noun Phrase' })
			expect(issues_for({ entities, concept: BIG, categories: only(1) })).toMatchObject([
				{ present: ['attributive'], missing_required: ['predicative_without_argument'], unexpected: ['attributive'] },
			])
		})

		const clausal_argument = ({ outer_agent, inner_agent }: { outer_agent: string; inner_agent: string }): PageSourceEntity[] => [
			open_clause({ Type: 'Independent' }),
			...noun_phrase({ stem: 'saul', features: { 'Semantic Role': 'Most Agent-like' }, noun_list_index: outer_agent }),
			open_phrase({ category: 'Adjective Phrase', features: { Usage: 'Predicative' } }),
			word({ category: 'Adjective', concept: BIG, features: { Degree: 'No Degree' } }),
			open_clause({ Type: 'Attributive Patient (Adjectival Object Complement)' }),
			...noun_phrase({ stem: 'saul', features: { 'Semantic Role': 'Most Agent-like' }, noun_list_index: inner_agent }),
			close_clause(),
			close_phrase(),
			close_clause(),
		]

		test('treats a clausal argument with the same agent as a same-participant clause', () => {
			const entities = clausal_argument({ outer_agent: '1', inner_agent: '1' })
			expect(issues_for({ entities, concept: BIG, categories: only(3) })).toEqual([])
		})

		test('treats a clausal argument with a different agent as a different-participant clause', () => {
			const entities = clausal_argument({ outer_agent: '1', inner_agent: '2' })
			expect(issues_for({ entities, concept: BIG, categories: only(4) })).toEqual([])
			expect(issues_for({ entities, concept: BIG, categories: only(3) })).toMatchObject([
				{ present: ['predicative_with_different_participant_clause'], missing_required: ['predicative_with_same_participant_clause'] },
			])
		})

		test('flags a same-participant clause when the ontology never allows one', () => {
			const entities = clausal_argument({ outer_agent: '1', inner_agent: '1' })
			expect(issues_for({ entities, concept: BIG, categories: only(4) })).toMatchObject([
				{ present: ['predicative_with_same_participant_clause'], unexpected: ['predicative_with_same_participant_clause'] },
			])
		})
	})
})
